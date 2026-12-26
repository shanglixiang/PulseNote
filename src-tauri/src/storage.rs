use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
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
    pub http_client: reqwest::Client,
}

impl Default for StorageState {
    fn default() -> Self {
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            last_backup_ms: Mutex::new(0),
            write_lock: Mutex::new(()),
            tmp_seq: AtomicU64::new(1),
            http_client,
        }
    }
}

/// Resolves to ~/Library/Application Support/PulseNote on macOS
/// and %APPDATA%\PulseNote on Windows (100% compatible with existing data).
pub fn default_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .data_dir()
        .map_err(|e| format!("无法获取系统应用数据目录: {e}"))?;
    Ok(base.join("PulseNote"))
}

pub fn active_data_dir(app: &AppHandle, custom_folder: Option<&str>) -> Result<PathBuf, String> {
    if let Some(custom) = custom_folder {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return Ok(PathBuf::from(trimmed));
        }
    }
    default_data_dir(app)
}

fn ensure_dir(dir: &Path) -> Result<(), String> {
    if !dir.exists() {
        fs::create_dir_all(dir).map_err(|e| format!("创建目录失败 {}: {e}", dir.display()))?;
    }
    Ok(())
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
    fs::write(&tmp_path, content.as_bytes())
        .map_err(|e| format!("写入临时文件失败 {}: {e}", tmp_path.display()))?;

    #[cfg(unix)]
    if secure_mode {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
    }

    #[cfg(windows)]
    {
        // Keep a .bak copy before replacing on Windows so a failure mid-rename never drops data
        let bak_path = file_path.with_extension("json.bak");
        if file_path.exists() {
            let _ = fs::remove_file(&bak_path);
            fs::rename(file_path, &bak_path)
                .map_err(|e| format!("备份旧文件失败 {}: {e}", file_path.display()))?;
        }
        if let Err(e) = fs::rename(&tmp_path, file_path) {
            if bak_path.exists() && !file_path.exists() {
                let _ = fs::rename(&bak_path, file_path);
            }
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("提交写入失败 {}: {e}", file_path.display()));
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
pub fn load_raw_workspace(app: AppHandle) -> Result<RawWorkspaceLoad, String> {
    let default_dir = default_data_dir(&app)?;
    ensure_dir(&default_dir)?;

    let settings_path = default_dir.join("settings.json");
    let raw_settings: Option<Value> = if settings_path.exists() {
        fs::read_to_string(&settings_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
    } else {
        None
    };

    let custom_folder = raw_settings
        .as_ref()
        .and_then(|v| v.get("customStorageFolderPath"))
        .and_then(|v| v.as_str());

    let active_dir = active_data_dir(&app, custom_folder)?;
    ensure_dir(&active_dir)?;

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
    custom_folder: Option<String>,
) -> Result<FolderWorkspaceRead, String> {
    let active_dir = active_data_dir(&app, custom_folder.as_deref())?;
    ensure_dir(&active_dir)?;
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
    settings: Value,
    custom_folder: Option<String>,
) -> Result<String, String> {
    let _guard = storage_state
        .write_lock
        .lock()
        .map_err(|_| "获取配置写锁失败".to_string())?;
    let default_dir = default_data_dir(&app)?;
    let settings_path = default_dir.join("settings.json");
    let serialized = serde_json::to_string_pretty(&settings)
        .map_err(|e| format!("序列化 settings.json 失败: {e}"))?;
    let seq = storage_state.tmp_seq.fetch_add(1, Ordering::Relaxed);
    atomic_write_string(&settings_path, &serialized, true, seq)?;
    let active_dir = active_data_dir(&app, custom_folder.as_deref())?;
    ensure_dir(&active_dir)?;
    Ok(active_dir.to_string_lossy().to_string())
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
    let root = PathBuf::from(&base_dir);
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponsePayload {
    pub status: u16,
    pub body: String,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn webdav_request(
    storage_state: State<'_, StorageState>,
    method: String,
    url: String,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> Result<HttpResponsePayload, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Ok(HttpResponsePayload {
            status: 0,
            body: String::new(),
            error: Some("WebDAV 服务器地址必须以 http:// 或 https:// 开头".to_string()),
        });
    }

    let req_method = match reqwest::Method::from_bytes(method.as_bytes()) {
        Ok(m) => m,
        Err(e) => {
            return Ok(HttpResponsePayload {
                status: 0,
                body: String::new(),
                error: Some(format!("不支持的 HTTP 方法 {method}: {e}")),
            })
        }
    };

    let mut req = storage_state.http_client.request(req_method, &url);
    for (k, v) in headers {
        req = req.header(&k, &v);
    }
    if let Some(b) = body {
        req = req.body(b);
    }

    match req.send().await {
        Ok(res) => {
            let status = res.status().as_u16();
            let text = res.text().await.unwrap_or_default();
            Ok(HttpResponsePayload {
                status,
                body: text,
                error: None,
            })
        }
        Err(e) => Ok(HttpResponsePayload {
            status: 0,
            body: String::new(),
            error: Some(format!("网络请求异常: {e}")),
        }),
    }
}
