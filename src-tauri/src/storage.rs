use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::error::Error as StdError;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

pub struct StorageState {
    pub last_backup_ms: Mutex<i64>,
    pub write_lock: Mutex<()>,
    pub tmp_seq: AtomicU64,
}

impl Default for StorageState {
    fn default() -> Self {
        Self {
            last_backup_ms: Mutex::new(0),
            write_lock: Mutex::new(()),
            tmp_seq: AtomicU64::new(1),
        }
    }
}

/// Strips outer matching quotes (e.g. from Windows Explorer "Copy as path").
fn strip_matching_quotes(raw: &str) -> &str {
    let mut s = raw.trim();
    loop {
        let next = if let Some(inner) = s.strip_prefix('"').and_then(|v| v.strip_suffix('"')) {
            Some(inner)
        } else if let Some(inner) = s.strip_prefix('\'').and_then(|v| v.strip_suffix('\'')) {
            Some(inner)
        } else if let Some(inner) = s.strip_prefix('“').and_then(|v| v.strip_suffix('”')) {
            Some(inner)
        } else {
            s.strip_prefix('‘').and_then(|v| v.strip_suffix('’'))
        };
        match next {
            Some(inner) => s = inner.trim(),
            None => break,
        }
    }
    s
}

/// Normalizes a Windows folder path string (quotes, verbatim prefix, slashes, drive root, UNC).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn sanitize_windows_path_str(raw: &str) -> String {
    let stripped = strip_matching_quotes(raw);
    if stripped.is_empty() {
        return String::new();
    }

    let mut s = stripped.replace('/', "\\");
    if s.len() >= 8 && s[..8].eq_ignore_ascii_case(r"\\?\UNC\") {
        s = format!(r"\\{}", &s[8..]);
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        s = rest.to_string();
    }

    let bytes = s.as_bytes();
    if bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return format!("{s}\\");
    }

    if let Some(unc_rest) = s.strip_prefix(r"\\") {
        let mut collapsed = String::with_capacity(unc_rest.len());
        let mut prev_sep = false;
        for ch in unc_rest.chars() {
            if ch == '\\' {
                if !prev_sep {
                    collapsed.push('\\');
                    prev_sep = true;
                }
            } else {
                collapsed.push(ch);
                prev_sep = false;
            }
        }
        let trimmed = collapsed.trim_end_matches('\\');
        return if trimmed.is_empty() {
            r"\\".to_string()
        } else {
            format!(r"\\{trimmed}")
        };
    }

    let mut collapsed = String::with_capacity(s.len());
    let mut prev_sep = false;
    for ch in s.chars() {
        if ch == '\\' {
            if !prev_sep {
                collapsed.push('\\');
                prev_sep = true;
            }
        } else {
            collapsed.push(ch);
            prev_sep = false;
        }
    }

    let cbytes = collapsed.as_bytes();
    if cbytes.len() == 3 && cbytes[0].is_ascii_alphabetic() && cbytes[1] == b':' && cbytes[2] == b'\\'
    {
        return collapsed;
    }

    collapsed.trim_end_matches('\\').to_string()
}

/// Sanitizes a custom folder path for the current platform.
pub fn sanitize_folder_path_str(raw: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        return sanitize_windows_path_str(raw);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let stripped = strip_matching_quotes(raw);
        if stripped.is_empty() {
            return String::new();
        }
        let expanded = if let Some(rest) = stripped.strip_prefix("~/") {
            match std::env::var("HOME") {
                Ok(home) if !home.trim().is_empty() => {
                    format!("{}/{}", home.trim_end_matches('/'), rest)
                }
                _ => stripped.to_string(),
            }
        } else if stripped == "~" {
            std::env::var("HOME").unwrap_or_else(|_| stripped.to_string())
        } else {
            stripped.to_string()
        };
        if expanded == "/" {
            "/".to_string()
        } else {
            expanded.trim_end_matches('/').to_string()
        }
    }
}

/// Validates a sanitized Windows absolute path (drive path like `D:\Data` or UNC `\\server\share`).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn validate_windows_folder_path(clean: &str) -> Result<(), String> {
    let invalid_msg = || {
        format!(
            "目录路径无效（{clean}），请输入完整的绝对路径，例如 D:\\PulseNoteData"
        )
    };
    let has_illegal_chars = |s: &str| {
        s.chars()
            .any(|c| matches!(c, '*' | '?' | '"' | '<' | '>' | '|' | ':'))
    };

    let bytes = clean.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && bytes[2] == b'\\'
    {
        if has_illegal_chars(&clean[3..]) {
            return Err(invalid_msg());
        }
        return Ok(());
    }

    if let Some(unc_rest) = clean.strip_prefix(r"\\") {
        let mut parts = unc_rest.split('\\');
        let server = parts.next().unwrap_or("");
        let share = parts.next().unwrap_or("");
        if server.is_empty() || share.is_empty() || has_illegal_chars(unc_rest) {
            return Err(invalid_msg());
        }
        return Ok(());
    }

    Err(invalid_msg())
}

/// Validates a sanitized custom folder path for the current platform.
pub fn validate_custom_folder_path(clean: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        return validate_windows_folder_path(clean);
    }
    #[cfg(not(target_os = "windows"))]
    {
        if !clean.starts_with('/') {
            return Err(format!(
                "目录路径无效（{clean}），请输入完整的绝对路径"
            ));
        }
        Ok(())
    }
}

/// Strips Windows verbatim path prefix (`\\?\`) and normalizes separators so displayed and saved paths stay clean.
pub fn normalize_fs_path(path: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let clean = sanitize_windows_path_str(&path.to_string_lossy());
        if !clean.is_empty() {
            return PathBuf::from(clean);
        }
    }
    path.to_path_buf()
}

/// Resolves to ~/Library/Application Support/PulseNote on macOS
/// and %APPDATA%\PulseNote on Windows (100% compatible with existing data).
pub fn default_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .data_dir()
        .map_err(|e| format!("无法获取系统应用数据目录: {e}"))?;
    Ok(normalize_fs_path(&base.join("PulseNote")))
}

pub fn active_data_dir(app: &AppHandle, custom_folder: Option<&str>) -> Result<PathBuf, String> {
    if let Some(custom) = custom_folder {
        let clean = sanitize_folder_path_str(custom);
        if !clean.is_empty() {
            validate_custom_folder_path(&clean)?;
            return Ok(PathBuf::from(clean));
        }
    }
    default_data_dir(app)
}

pub fn ensure_dir(dir: &Path) -> Result<(), String> {
    if dir.is_dir() {
        return Ok(());
    }
    if dir.exists() {
        return Err(format!("目标路径不是有效目录: {}", dir.display()));
    }
    if let Err(e) = fs::create_dir_all(dir) {
        // Windows drive roots, junctions, and cloud-sync reparse points may report AlreadyExists/AccessDenied
        if dir.is_dir() {
            return Ok(());
        }
        return Err(format!("创建目录失败 {}: {e}", dir.display()));
    }
    Ok(())
}

/// Verifies a storage directory exists (creating it if needed) and can be written to by PulseNote.
pub fn validate_writable_dir(dir: &Path, seq: u64) -> Result<(), String> {
    ensure_dir(dir)?;
    let probe_path = dir.join(format!(
        "pulsenote_write_probe_{}_{}.txt",
        std::process::id(),
        seq
    ));
    #[cfg(windows)]
    let write_res = write_with_retry(&probe_path, b"ok");
    #[cfg(not(windows))]
    let write_res = fs::write(&probe_path, b"ok");
    write_res.map_err(|e| {
        format!(
            "目录无写入权限或不可访问 ({})：{}。请选择用户有读写权限的目录（如文档目录或 D:\\PulseNoteData）",
            dir.display(),
            e
        )
    })?;
    let _ = fs::remove_file(&probe_path);
    Ok(())
}

#[cfg(windows)]
fn is_transient_win_fs_error(err: &std::io::Error) -> bool {
    matches!(err.kind(), std::io::ErrorKind::PermissionDenied)
        || matches!(err.raw_os_error(), Some(5) | Some(32) | Some(33))
}

#[cfg(windows)]
fn write_with_retry(path: &Path, content: &[u8]) -> std::io::Result<()> {
    let delays_ms = [30u64, 60, 100, 150, 220];
    let mut last_err = None;
    for attempt in 0..=delays_ms.len() {
        match fs::write(path, content) {
            Ok(()) => return Ok(()),
            Err(e) => {
                let retryable = is_transient_win_fs_error(&e);
                last_err = Some(e);
                if !retryable || attempt == delays_ms.len() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(delays_ms[attempt]));
            }
        }
    }
    Err(last_err.unwrap_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::Other, "write failed")
    }))
}

#[cfg(windows)]
fn rename_with_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    let delays_ms = [30u64, 60, 100, 150, 220];
    let mut last_err = None;
    for attempt in 0..=delays_ms.len() {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(e) => {
                let retryable = is_transient_win_fs_error(&e);
                last_err = Some(e);
                if !retryable || attempt == delays_ms.len() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(delays_ms[attempt]));
            }
        }
    }
    Err(last_err.unwrap_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::Other, "rename failed")
    }))
}

fn atomic_write_string(
    file_path: &Path,
    content: &str,
    secure_mode: bool,
    seq: u64,
) -> Result<(), String> {
    if let Some(parent) = file_path.parent() {
        ensure_dir(parent)?;
    }
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp_name = format!(
        "{}.{}.{}.{}.tmp",
        file_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("data"),
        std::process::id(),
        ts,
        seq
    );
    let tmp_path = file_path.with_file_name(tmp_name);
    #[cfg(windows)]
    let tmp_write = write_with_retry(&tmp_path, content.as_bytes());
    #[cfg(not(windows))]
    let tmp_write = fs::write(&tmp_path, content.as_bytes());
    tmp_write.map_err(|e| format!("写入临时文件失败 {}: {e}", tmp_path.display()))?;

    #[cfg(unix)]
    if secure_mode {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
    }

    #[cfg(windows)]
    {
        // On Windows, cloud-sync daemons (OneDrive / Jianguoyun) or Windows Defender may hold
        // brief locks on settings.json / workspace.json causing ERROR_SHARING_VIOLATION (32) or
        // ERROR_ACCESS_DENIED (5) during rename. Keep a .bak copy, retry renames with backoff,
        // and fall back to direct overwrite if a sync client blocks renaming the target file.
        let bak_path = file_path.with_extension("json.bak");
        let mut backed_up_by_rename = false;
        if file_path.exists() {
            let _ = fs::remove_file(&bak_path);
            if rename_with_retry(file_path, &bak_path).is_ok() {
                backed_up_by_rename = true;
            } else {
                // Keep a copy backup and try direct in-place write below
                let _ = fs::copy(file_path, &bak_path);
            }
        }

        if backed_up_by_rename || !file_path.exists() {
            if let Err(e) = rename_with_retry(&tmp_path, file_path) {
                // Fallback to direct write if rename is still blocked by antivirus/sync lock
                if let Err(write_err) = write_with_retry(file_path, content.as_bytes()) {
                    if backed_up_by_rename && bak_path.exists() && !file_path.exists() {
                        let _ = rename_with_retry(&bak_path, file_path);
                    }
                    let _ = fs::remove_file(&tmp_path);
                    return Err(format!(
                        "提交写入失败 {}: {}（回退写入亦失败: {}）",
                        file_path.display(),
                        e,
                        write_err
                    ));
                }
                let _ = fs::remove_file(&tmp_path);
            }
        } else {
            // Target stayed in place because another process held a rename handle; overwrite in place
            if let Err(write_err) = write_with_retry(file_path, content.as_bytes()) {
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("写入文件失败 {}: {write_err}", file_path.display()));
            }
            let _ = fs::remove_file(&tmp_path);
        }

        let _ = fs::remove_file(&bak_path);
    }

    #[cfg(not(windows))]
    {
        if let Err(e) = fs::rename(&tmp_path, file_path) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("提交写入失败 {}: {e}", file_path.display()));
        }
    }

    #[cfg(unix)]
    if secure_mode {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(file_path, fs::Permissions::from_mode(0o600));
    }

    #[cfg(not(unix))]
    let _ = secure_mode;

    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawWorkspaceLoad {
    pub raw_snapshot: Option<Value>,
    pub raw_settings: Option<Value>,
    pub active_data_path: String,
    pub default_data_path: String,
    pub is_first_run: bool,
    pub recovered_from_backup: Option<String>,
    pub load_error: Option<String>,
}

fn try_recover_from_backups(active_dir: &Path) -> Option<(Value, String)> {
    let backup_dir = active_dir.join("backups");
    let entries = fs::read_dir(&backup_dir).ok()?;
    let mut names: Vec<String> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| n.starts_with("workspace-") && n.ends_with(".json"))
        .collect();
    names.sort();
    names.reverse();
    for name in names {
        let path = backup_dir.join(&name);
        if let Ok(text) = fs::read_to_string(&path) {
            if let Ok(val) = serde_json::from_str::<Value>(&text) {
                return Some((val, name));
            }
        }
    }
    None
}

fn read_workspace_snapshot_safe(
    active_dir: &Path,
) -> (Option<Value>, bool, Option<String>, Option<String>) {
    let ws_path = active_dir.join("workspace.json");
    if !ws_path.exists() {
        // On Windows, if a crash happened mid-replace, recover .json.bak if present
        let bak_path = ws_path.with_extension("json.bak");
        if bak_path.exists() {
            if let Ok(text) = fs::read_to_string(&bak_path) {
                if let Ok(val) = serde_json::from_str::<Value>(&text) {
                    let _ = fs::rename(&bak_path, &ws_path);
                    return (Some(val), false, Some("workspace.json.bak".to_string()), None);
                }
            }
        }
        return (None, true, None, None);
    }

    match fs::read_to_string(&ws_path) {
        Ok(text) => match serde_json::from_str::<Value>(&text) {
            Ok(val) => (Some(val), false, None, None),
            Err(parse_err) => {
                // Preserve the corrupted file for manual inspection so data is never silently wiped
                let stamp = Local::now().format("%Y%m%d-%H%M%S").to_string();
                let corrupt_copy = active_dir.join(format!("workspace.corrupt-{stamp}.json"));
                let _ = fs::copy(&ws_path, &corrupt_copy);

                if let Some((backup_val, backup_name)) = try_recover_from_backups(active_dir) {
                    (Some(backup_val), false, Some(backup_name), None)
                } else {
                    (
                        None,
                        false,
                        None,
                        Some(format!(
                            "workspace.json 解析损坏（已保留副本 {}）：{}",
                            corrupt_copy
                                .file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or("workspace.corrupt.json"),
                            parse_err
                        )),
                    )
                }
            }
        },
        Err(read_err) => {
            if let Some((backup_val, backup_name)) = try_recover_from_backups(active_dir) {
                (Some(backup_val), false, Some(backup_name), None)
            } else {
                (
                    None,
                    false,
                    None,
                    Some(format!("读取 workspace.json 失败：{read_err}")),
                )
            }
        }
    }
}

#[tauri::command]
pub fn load_raw_workspace(
    app: AppHandle,
    storage_state: State<'_, StorageState>,
    secret_state: State<'_, crate::secrets::SecretState>,
) -> Result<RawWorkspaceLoad, String> {
    let default_dir = default_data_dir(&app)?;
    ensure_dir(&default_dir)?;

    let settings_path = default_dir.join("settings.json");
    let settings_bak_path = settings_path.with_extension("json.bak");
    let mut raw_settings: Option<Value> = if settings_path.exists() {
        fs::read_to_string(&settings_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .or_else(|| {
                if settings_bak_path.exists() {
                    fs::read_to_string(&settings_bak_path)
                        .ok()
                        .and_then(|s| serde_json::from_str(&s).ok())
                } else {
                    None
                }
            })
    } else if settings_bak_path.exists() {
        let recovered = fs::read_to_string(&settings_bak_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok());
        if recovered.is_some() {
            let _ = fs::rename(&settings_bak_path, &settings_path);
        }
        recovered
    } else {
        None
    };

    if let Some(settings) = raw_settings.as_mut() {
        if crate::secrets::hydrate_loaded_settings(&secret_state, settings) {
            // Legacy plain-text password migrated into the keychain: rewrite settings.json without it.
            let sanitized = crate::secrets::prepare_settings_for_disk(&secret_state, settings);
            if let Ok(serialized) = serde_json::to_string_pretty(&sanitized) {
                if let Ok(_guard) = storage_state.write_lock.lock() {
                    let seq = storage_state.tmp_seq.fetch_add(1, Ordering::Relaxed);
                    let _ = atomic_write_string(&settings_path, &serialized, true, seq);
                }
            }
        }
    }

    let custom_folder = raw_settings
        .as_ref()
        .and_then(|v| v.get("customStorageFolderPath"))
        .and_then(|v| v.as_str());

    let (active_dir, custom_dir_error) = match active_data_dir(&app, custom_folder) {
        Ok(dir) => match ensure_dir(&dir) {
            Ok(()) => (dir, None),
            Err(e) => (
                default_dir.clone(),
                Some(format!(
                    "自定义数据目录不可用（{}），请在「设置 → 存储与坚果云同步」中重新选择有效目录：{e}",
                    dir.display()
                )),
            ),
        },
        Err(e) => (
            default_dir.clone(),
            Some(format!(
                "自定义数据目录配置无效，请在「设置 → 存储与坚果云同步」中重新选择有效目录：{e}"
            )),
        ),
    };

    if let Some(err_msg) = custom_dir_error {
        return Ok(RawWorkspaceLoad {
            raw_snapshot: None,
            raw_settings,
            active_data_path: active_dir.to_string_lossy().to_string(),
            default_data_path: default_dir.to_string_lossy().to_string(),
            is_first_run: false,
            recovered_from_backup: None,
            load_error: Some(err_msg),
        });
    }

    let (raw_snapshot, is_first_run, recovered_from_backup, load_error) =
        read_workspace_snapshot_safe(&active_dir);

    Ok(RawWorkspaceLoad {
        raw_snapshot,
        raw_settings,
        active_data_path: active_dir.to_string_lossy().to_string(),
        default_data_path: default_dir.to_string_lossy().to_string(),
        is_first_run,
        recovered_from_backup,
        load_error,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderWorkspaceRead {
    pub raw_snapshot: Option<Value>,
    pub exists: bool,
    pub load_error: Option<String>,
}

#[tauri::command]
pub fn read_workspace_at_folder(
    app: AppHandle,
    storage_state: State<'_, StorageState>,
    custom_folder: Option<String>,
) -> Result<FolderWorkspaceRead, String> {
    let active_dir = active_data_dir(&app, custom_folder.as_deref())?;
    let seq = storage_state.tmp_seq.fetch_add(1, Ordering::Relaxed);
    validate_writable_dir(&active_dir, seq)?;
    let (raw_snapshot, is_first_run, _recovered, load_error) =
        read_workspace_snapshot_safe(&active_dir);
    Ok(FolderWorkspaceRead {
        raw_snapshot,
        exists: !is_first_run,
        load_error,
    })
}

fn maybe_write_rolling_backup(
    active_dir: &Path,
    serialized: &str,
    storage_state: &StorageState,
) {
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);

    {
        let mut last = match storage_state.last_backup_ms.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        if now_ms - *last < 30 * 60 * 1000 {
            return;
        }
        *last = now_ms;
    }

    let backup_dir = active_dir.join("backups");
    if ensure_dir(&backup_dir).is_err() {
        return;
    }

    let stamp = Local::now().format("%Y%m%d-%H%M%S").to_string();
    let backup_file = backup_dir.join(format!("workspace-{stamp}.json"));
    let _ = fs::write(&backup_file, serialized.as_bytes());

    if let Ok(entries) = fs::read_dir(&backup_dir) {
        let mut names: Vec<String> = entries
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| n.starts_with("workspace-") && n.ends_with(".json"))
            .collect();
        names.sort();
        names.reverse();
        for stale in names.into_iter().skip(12) {
            let _ = fs::remove_file(backup_dir.join(stale));
        }
    }
}

#[tauri::command]
pub fn save_workspace_json(
    app: AppHandle,
    storage_state: State<'_, StorageState>,
    snapshot: Value,
    custom_folder: Option<String>,
) -> Result<(), String> {
    let _guard = storage_state
        .write_lock
        .lock()
        .map_err(|_| "获取存储写锁失败".to_string())?;
    let active_dir = active_data_dir(&app, custom_folder.as_deref())?;
    let ws_path = active_dir.join("workspace.json");
    let serialized = serde_json::to_string_pretty(&snapshot)
        .map_err(|e| format!("序列化 workspace.json 失败: {e}"))?;
    let seq = storage_state.tmp_seq.fetch_add(1, Ordering::Relaxed);
    atomic_write_string(&ws_path, &serialized, false, seq)?;
    maybe_write_rolling_backup(&active_dir, &serialized, &storage_state);
    Ok(())
}

#[tauri::command]
pub fn save_settings_json(
    app: AppHandle,
    storage_state: State<'_, StorageState>,
    secret_state: State<'_, crate::secrets::SecretState>,
    settings: Value,
    custom_folder: Option<String>,
) -> Result<String, String> {
    let _guard = storage_state
        .write_lock
        .lock()
        .map_err(|_| "获取配置写锁失败".to_string())?;

    // Validate the target data directory FIRST so an invalid/read-only path never corrupts settings.json
    let active_dir = active_data_dir(&app, custom_folder.as_deref())?;
    let probe_seq = storage_state.tmp_seq.fetch_add(1, Ordering::Relaxed);
    validate_writable_dir(&active_dir, probe_seq)?;

    let default_dir = default_data_dir(&app)?;
    let settings_path = default_dir.join("settings.json");
    let sanitized = crate::secrets::prepare_settings_for_disk(&secret_state, &settings);
    let serialized = serde_json::to_string_pretty(&sanitized)
        .map_err(|e| format!("序列化 settings.json 失败: {e}"))?;
    let seq = storage_state.tmp_seq.fetch_add(1, Ordering::Relaxed);
    atomic_write_string(&settings_path, &serialized, true, seq)?;
    Ok(active_dir.to_string_lossy().to_string())
}

pub fn validate_backup_json_value(val: &Value) -> Result<(), String> {
    let Some(obj) = val.as_object() else {
        return Err("备份文件格式无效：根节点必须是 JSON 对象".to_string());
    };
    let has_todos = obj.get("todos").map(|v| v.is_array()).unwrap_or(false);
    let has_notes = obj.get("notes").map(|v| v.is_array()).unwrap_or(false);
    if !has_todos && !has_notes {
        return Err("所选文件不是有效的轻笺 PulseNote 工作区快照（缺少 todos / notes 数据）".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn export_workspace_backup(
    storage_state: State<'_, StorageState>,
    snapshot: Value,
    target_path: String,
) -> Result<String, String> {
    let trimmed = target_path.trim();
    if trimmed.is_empty() {
        return Err("导出文件路径不能为空".to_string());
    }
    let clean = normalize_fs_path(Path::new(trimmed));
    let serialized = serde_json::to_string_pretty(&snapshot)
        .map_err(|e| format!("序列化备份快照失败: {e}"))?;
    let seq = storage_state.tmp_seq.fetch_add(1, Ordering::Relaxed);
    atomic_write_string(&clean, &serialized, false, seq)?;
    Ok(clean.to_string_lossy().to_string())
}

#[tauri::command]
pub fn read_workspace_backup_file(file_path: String) -> Result<Value, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("备份文件路径不能为空".to_string());
    }
    let clean = normalize_fs_path(Path::new(trimmed));
    let text = fs::read_to_string(&clean)
        .map_err(|e| format!("读取备份文件失败 ({}): {e}", clean.display()))?;
    let val: Value = serde_json::from_str(&text)
        .map_err(|e| format!("解析 JSON 备份文件失败：{e}"))?;
    validate_backup_json_value(&val)?;
    Ok(val)
}

#[cfg(test)]
mod backup_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_workspace_backup_json_payloads() {
        assert!(validate_backup_json_value(&json!({ "todos": [], "notes": [] })).is_ok());
        assert!(validate_backup_json_value(&json!({ "todos": [] })).is_ok());
        assert!(validate_backup_json_value(&json!([])).is_err());
        assert!(validate_backup_json_value(&json!({ "hello": "world" })).is_err());
    }

    #[test]
    fn sanitizes_windows_folder_paths() {
        assert_eq!(sanitize_windows_path_str(r#"  "D:\PulseNoteData"  "#), r"D:\PulseNoteData");
        assert_eq!(sanitize_windows_path_str(r"'D:\PulseNoteData\'"), r"D:\PulseNoteData");
        assert_eq!(sanitize_windows_path_str(r"\\?\D:\PulseNoteData\"), r"D:\PulseNoteData");
        assert_eq!(
            sanitize_windows_path_str(r"\\?\UNC\server\share\Data\"),
            r"\\server\share\Data"
        );
        assert_eq!(sanitize_windows_path_str("D:/a//b/"), r"D:\a\b");
        assert_eq!(sanitize_windows_path_str("D:"), r"D:\");
        assert_eq!(sanitize_windows_path_str("D:/"), r"D:\");
        assert_eq!(sanitize_windows_path_str(r"\\server\share\"), r"\\server\share");
        assert_eq!(sanitize_windows_path_str(r"//?/D:/Sync/"), r"D:\Sync");
    }

    #[test]
    fn validates_windows_folder_paths() {
        assert!(validate_windows_folder_path(r"D:\PulseNoteData").is_ok());
        assert!(validate_windows_folder_path(r"D:\").is_ok());
        assert!(validate_windows_folder_path(r"\\nas\notes").is_ok());
        assert!(validate_windows_folder_path(r"\\nas\notes\sub").is_ok());
        assert!(validate_windows_folder_path("PulseNoteData").is_err());
        assert!(validate_windows_folder_path(r"D:\bad*path").is_err());
        assert!(validate_windows_folder_path(r"D:\a:b").is_err());
        assert!(validate_windows_folder_path(r"\\onlyserver").is_err());
    }

    #[test]
    fn validate_writable_dir_creates_and_cleans_probe_file() {
        let dir = std::env::temp_dir().join(format!(
            "pulsenote_storage_test_{}_{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        assert!(validate_writable_dir(&dir, 42).is_ok());
        let expected_probe = dir.join(format!(
            "pulsenote_write_probe_{}_{}.txt",
            std::process::id(),
            42
        ));
        assert!(!expected_probe.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownFileEntry {
    pub path: String,
    pub base_name: String,
    pub content: String,
}

fn collect_md_paths(target: &Path, out: &mut Vec<PathBuf>) {
    if !target.exists() {
        return;
    }
    if target.is_dir() {
        if let Ok(entries) = fs::read_dir(target) {
            for entry in entries.flatten() {
                let p = entry.path();
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    if name.starts_with('.') {
                        continue;
                    }
                }
                collect_md_paths(&p, out);
            }
        }
    } else if target.is_file() {
        if let Some(ext) = target.extension().and_then(|e| e.to_str()) {
            let low = ext.to_lowercase();
            if low == "md" || low == "markdown" || low == "txt" {
                out.push(target.to_path_buf());
            }
        }
    }
}

#[tauri::command]
pub fn read_markdown_files(paths: Vec<String>) -> Vec<MarkdownFileEntry> {
    let mut collected = Vec::new();
    for p in paths {
        collect_md_paths(Path::new(&p), &mut collected);
    }
    collected.sort();

    collected
        .into_iter()
        .filter_map(|p| {
            let content = fs::read_to_string(&p).ok()?;
            let base_name = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            Some(MarkdownFileEntry {
                path: p.to_string_lossy().to_string(),
                base_name,
                content,
            })
        })
        .collect()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelativeTextFile {
    pub rel_path: String,
    pub content: String,
}

#[tauri::command]
pub fn write_text_files(base_dir: String, files: Vec<RelativeTextFile>) -> Result<Vec<String>, String> {
    let root = normalize_fs_path(Path::new(&base_dir));
    ensure_dir(&root)?;
    let mut written = Vec::with_capacity(files.len());
    for file in files {
        // Prevent writing outside base_dir via parent traversal
        let rel = Path::new(&file.rel_path);
        if rel.is_absolute()
            || rel
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err(format!("非法导出路径: {}", file.rel_path));
        }
        let target = root.join(rel);
        if let Some(parent) = target.parent() {
            ensure_dir(parent)?;
        }
        fs::write(&target, file.content.as_bytes())
            .map_err(|e| format!("写入文件失败 {}: {e}", target.display()))?;
        written.push(target.to_string_lossy().to_string());
    }
    Ok(written)
}

pub fn format_reqwest_error(err: &reqwest::Error) -> String {
    let mut chain = Vec::new();
    let mut cur: Option<&dyn StdError> = Some(err);
    while let Some(e) = cur {
        let msg = e.to_string();
        if !chain.contains(&msg) {
            chain.push(msg);
        }
        cur = e.source();
    }
    let detail = chain.join(" -> ");
    let lower = detail.to_lowercase();

    let hint = if err.is_timeout() || lower.contains("timed out") {
        "连接超时（请检查网络，或尝试在代理策略中切换为「直连」或「自定义代理」）"
    } else if lower.contains("proxy") || lower.contains("socks") || lower.contains("tunnel") {
        "代理连接异常（请确认代理软件已启动且端口正确，或将代理策略切换为「直连（绕过代理）」）"
    } else if lower.contains("certificate") || lower.contains("tls") || lower.contains("ssl") || lower.contains("handshake") {
        "TLS/证书握手失败（若开启了抓包或系统代理，请尝试切换为「直连（绕过代理）」）"
    } else if lower.contains("dns") || lower.contains("resolve") || lower.contains("no such host") {
        "域名解析失败（请检查 DNS 或网络代理设置）"
    } else if lower.contains("connection refused") || lower.contains("10061") {
        "连接被拒绝（常见于系统代理指向了未启动的本地端口，建议切换为「直连（绕过代理）」）"
    } else {
        "网络请求异常"
    };

    format!("{hint}：{detail}")
}

/// Builds a fresh reqwest Client so Windows/macOS system proxy changes take effect immediately
/// without restarting PulseNote. Supports system proxy, direct (no_proxy), and custom HTTP/SOCKS5 proxy.
pub fn build_http_client(
    proxy_mode: &str,
    proxy_url: Option<&str>,
    connect_timeout_secs: u64,
    request_timeout_secs: Option<u64>,
) -> Result<reqwest::Client, String> {
    let make_builder = |use_native_certs: bool| -> Result<reqwest::ClientBuilder, String> {
        let mut builder = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(connect_timeout_secs))
            .tls_built_in_native_certs(use_native_certs);

        if let Some(total) = request_timeout_secs {
            builder = builder.timeout(Duration::from_secs(total));
        }

        match proxy_mode {
            "direct" => {
                builder = builder.no_proxy();
            }
            "custom" => {
                let raw = proxy_url.unwrap_or("").trim();
                if raw.is_empty() {
                    return Err("已选择自定义代理，但代理地址为空".to_string());
                }
                let proxy = reqwest::Proxy::all(raw)
                    .map_err(|e| format!("代理地址格式无效 ({raw}): {e}"))?;
                builder = builder.no_proxy().proxy(proxy);
            }
            // "auto" and "system": use reqwest's built-in system-proxy (WinINET / macOS / env vars)
            _ => {}
        }

        Ok(builder)
    };

    match make_builder(true)?.build() {
        Ok(client) => Ok(client),
        Err(_) => make_builder(false)?
            .build()
            .map_err(|e| format!("初始化 HTTP 客户端失败: {e}")),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponsePayload {
    pub status: u16,
    pub body: String,
    pub error: Option<String>,
    pub used_direct_fallback: bool,
    /// Entity tag returned by the server (used for optimistic-concurrency `If-Match` writes)
    pub etag: Option<String>,
}

async fn send_webdav_once(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    headers: &HashMap<String, String>,
    body: Option<&str>,
) -> Result<(u16, String, Option<String>), reqwest::Error> {
    let mut req = client.request(method, url);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    if let Some(b) = body {
        req = req.body(b.to_string());
    }
    let res = req.send().await?;
    let status = res.status().as_u16();
    let etag = res
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    let text = res.text().await.unwrap_or_default();
    Ok((status, text, etag))
}

#[tauri::command]
pub async fn webdav_request(
    method: String,
    url: String,
    headers: HashMap<String, String>,
    body: Option<String>,
    proxy_mode: Option<String>,
    proxy_url: Option<String>,
) -> Result<HttpResponsePayload, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Ok(HttpResponsePayload {
            status: 0,
            body: String::new(),
            error: Some("WebDAV 服务器地址必须以 http:// 或 https:// 开头".to_string()),
            used_direct_fallback: false,
            etag: None,
        });
    }

    let req_method = match reqwest::Method::from_bytes(method.as_bytes()) {
        Ok(m) => m,
        Err(e) => {
            return Ok(HttpResponsePayload {
                status: 0,
                body: String::new(),
                error: Some(format!("不支持的 HTTP 方法 {method}: {e}")),
                used_direct_fallback: false,
                etag: None,
            })
        }
    };

    let mode = proxy_mode
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("auto");

    let primary_connect = if mode == "auto" { 8 } else { 12 };
    let primary_timeout = if mode == "auto" { 15 } else { 22 };

    let client = match build_http_client(mode, proxy_url.as_deref(), primary_connect, Some(primary_timeout)) {
        Ok(c) => c,
        Err(e) => {
            return Ok(HttpResponsePayload {
                status: 0,
                body: String::new(),
                error: Some(e),
                used_direct_fallback: false,
                etag: None,
            })
        }
    };

    match send_webdav_once(&client, req_method.clone(), &url, &headers, body.as_deref()).await {
        Ok((status, text, etag)) => Ok(HttpResponsePayload {
            status,
            body: text,
            error: None,
            used_direct_fallback: false,
            etag,
        }),
        Err(first_err) => {
            // In "auto" mode, if the system proxy blocked/refused/timed out the WebDAV request,
            // transparently retry via direct connection (no_proxy).
            if mode == "auto" {
                if let Ok(direct_client) = build_http_client("direct", None, 10, Some(20)) {
                    match send_webdav_once(
                        &direct_client,
                        req_method,
                        &url,
                        &headers,
                        body.as_deref(),
                    )
                    .await
                    {
                        Ok((status, text, etag)) => {
                            return Ok(HttpResponsePayload {
                                status,
                                body: text,
                                error: None,
                                used_direct_fallback: true,
                                etag,
                            });
                        }
                        Err(direct_err) => {
                            return Ok(HttpResponsePayload {
                                status: 0,
                                body: String::new(),
                                error: Some(format!(
                                    "系统代理与直连均连接失败。\n· 代理尝试：{}\n· 直连尝试：{}",
                                    format_reqwest_error(&first_err),
                                    format_reqwest_error(&direct_err)
                                )),
                                used_direct_fallback: false,
                                etag: None,
                            });
                        }
                    }
                }
            }

            Ok(HttpResponsePayload {
                status: 0,
                body: String::new(),
                error: Some(format_reqwest_error(&first_err)),
                used_direct_fallback: false,
                etag: None,
            })
        }
    }
}
