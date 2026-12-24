use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

pub struct StorageState {
    pub last_backup_ms: Mutex<i64>,
}

impl Default for StorageState {
    fn default() -> Self {
        Self {
            last_backup_ms: Mutex::new(0),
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

fn atomic_write_string(file_path: &Path, content: &str, secure_mode: bool) -> Result<(), String> {
    if let Some(parent) = file_path.parent() {
        ensure_dir(parent)?;
    }
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp_name = format!(
        "{}.{}.{}.tmp",
        file_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("data"),
        std::process::id(),
        ts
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
    if file_path.exists() {
        let _ = fs::remove_file(file_path);
    }

    fs::rename(&tmp_path, file_path)
        .map_err(|e| format!("提交写入失败 {}: {e}", file_path.display()))?;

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

    let ws_path = active_dir.join("workspace.json");
    let is_first_run = !ws_path.exists();
    let raw_snapshot: Option<Value> = if ws_path.exists() {
        fs::read_to_string(&ws_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
    } else {
        None
    };

    Ok(RawWorkspaceLoad {
        raw_snapshot,
        raw_settings,
        active_data_path: active_dir.to_string_lossy().to_string(),
        default_data_path: default_dir.to_string_lossy().to_string(),
        is_first_run,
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
    let active_dir = active_data_dir(&app, custom_folder.as_deref())?;
    let ws_path = active_dir.join("workspace.json");
    let serialized = serde_json::to_string_pretty(&snapshot)
        .map_err(|e| format!("序列化 workspace.json 失败: {e}"))?;
    atomic_write_string(&ws_path, &serialized, false)?;
    maybe_write_rolling_backup(&active_dir, &serialized, &storage_state);
    Ok(())
}

#[tauri::command]
pub fn save_settings_json(
    app: AppHandle,
    settings: Value,
    custom_folder: Option<String>,
) -> Result<String, String> {
    let default_dir = default_data_dir(&app)?;
    let settings_path = default_dir.join("settings.json");
    let serialized = serde_json::to_string_pretty(&settings)
        .map_err(|e| format!("序列化 settings.json 失败: {e}"))?;
    atomic_write_string(&settings_path, &serialized, true)?;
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
    method: String,
    url: String,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> HttpResponsePayload {
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return HttpResponsePayload {
                status: 0,
                body: String::new(),
                error: Some(format!("初始化 HTTP 客户端失败: {e}")),
            }
        }
    };

    let req_method = match reqwest::Method::from_bytes(method.as_bytes()) {
        Ok(m) => m,
        Err(e) => {
            return HttpResponsePayload {
                status: 0,
                body: String::new(),
                error: Some(format!("不支持的 HTTP 方法 {method}: {e}")),
            }
        }
    };

    let mut req = client.request(req_method, &url);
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
            HttpResponsePayload {
                status,
                body: text,
                error: None,
            }
        }
        Err(e) => HttpResponsePayload {
            status: 0,
            body: String::new(),
            error: Some(format!("网络请求异常: {e}")),
        },
    }
}
