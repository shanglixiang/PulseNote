use futures_util::StreamExt;
use serde::Serialize;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

pub struct UpdaterState {
    pub cancel_flag: Arc<AtomicBool>,
    pub is_downloading: Arc<AtomicBool>,
}

impl Default for UpdaterState {
    fn default() -> Self {
        Self {
            cancel_flag: Arc::new(AtomicBool::new(false)),
            is_downloading: Arc::new(AtomicBool::new(false)),
        }
    }
}

struct DownloadActiveGuard(Arc<AtomicBool>);

impl Drop for DownloadActiveGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

fn updates_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取更新缓存目录: {e}"))?
        .join("updates");
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("创建更新缓存目录失败: {e}"))?;
    }
    Ok(dir)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawReleaseFetch {
    pub status: u16,
    pub current_version: String,
    pub platform: String,
    pub arch: String,
    pub body: String,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn fetch_latest_github_release(app: AppHandle, api_url: String) -> RawReleaseFetch {
    let current_version = app.package_info().version.to_string();
    let platform = if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "win32"
    } else {
        "linux"
    }
    .to_string();
    let arch = if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x64"
    }
    .to_string();

    let client = match crate::storage::build_http_client("auto", None, 10, Some(15)) {
        Ok(c) => c,
        Err(e) => {
            return RawReleaseFetch {
                status: 0,
                current_version,
                platform,
                arch,
                body: String::new(),
                error: Some(format!("初始化更新请求失败: {e}")),
            }
        }
    };

    let ua = format!("PulseNote-Desktop/{current_version}");
    let res = match client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", &ua)
        .send()
        .await
    {
        Ok(resp) => Ok(resp),
        Err(first_err) => {
            if let Ok(direct) = crate::storage::build_http_client("direct", None, 10, Some(15)) {
                match direct
                    .get(&api_url)
                    .header("Accept", "application/vnd.github+json")
                    .header("User-Agent", &ua)
                    .send()
                    .await
                {
                    Ok(resp) => Ok(resp),
                    Err(_) => Err(first_err),
                }
            } else {
                Err(first_err)
            }
        }
    };

    match res {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            RawReleaseFetch {
                status,
                current_version,
                platform,
                arch,
                body,
                error: None,
            }
        }
        Err(e) => {
            let msg = format!("检查更新失败：{}", crate::storage::format_reqwest_error(&e));
            RawReleaseFetch {
                status: 0,
                current_version,
                platform,
                arch,
                body: String::new(),
                error: Some(msg),
            }
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadProgressPayload {
    pub status: String,
    pub percent: u8,
    pub transferred_bytes: u64,
    pub total_bytes: u64,
    pub file_path: Option<String>,
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadOutcome {
    pub ok: bool,
    pub file_path: Option<String>,
    pub cancelled: Option<bool>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn download_update_file(
    app: AppHandle,
    updater_state: State<'_, UpdaterState>,
    download_url: String,
    file_name: String,
    expected_size: u64,
) -> Result<DownloadOutcome, String> {
    if updater_state
        .is_downloading
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(DownloadOutcome {
            ok: false,
            file_path: None,
            cancelled: None,
            error: Some("已有更新包正在下载中，请稍候".to_string()),
        });
    }
    let _active_guard = DownloadActiveGuard(updater_state.is_downloading.clone());

    updater_state.cancel_flag.store(false, Ordering::SeqCst);
    let cancel_flag = updater_state.cancel_flag.clone();

    let safe_name = Path::new(&file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "非法安装包文件名".to_string())?
        .to_string();

    let dir = updates_dir(&app)?;
    let final_path = dir.join(&safe_name);
    let part_path = dir.join(format!("{safe_name}.part"));
    if part_path.exists() {
        let _ = fs::remove_file(&part_path);
    }

    let version = app.package_info().version.to_string();
    let ua = format!("PulseNote-Desktop/{version}");
    let client = crate::storage::build_http_client("auto", None, 20, None)
        .map_err(|e| format!("创建下载客户端失败: {e}"))?;

    let send_res = match client.get(&download_url).header("User-Agent", &ua).send().await {
        Ok(r) => Ok(r),
        Err(first_err) => {
            if let Ok(direct) = crate::storage::build_http_client("direct", None, 20, None) {
                match direct.get(&download_url).header("User-Agent", &ua).send().await {
                    Ok(r) => Ok(r),
                    Err(_) => Err(first_err),
                }
            } else {
                Err(first_err)
            }
        }
    };

    let resp = match send_res {
        Ok(r) => r,
        Err(e) => {
            let msg = format!("下载连接失败：{}", crate::storage::format_reqwest_error(&e));
            let _ = app.emit(
                "updater:progress",
                UpdateDownloadProgressPayload {
                    status: "error".into(),
                    percent: 0,
                    transferred_bytes: 0,
                    total_bytes: expected_size,
                    file_path: None,
                    error: Some(msg.clone()),
                },
            );
            return Ok(DownloadOutcome {
                ok: false,
                file_path: None,
                cancelled: None,
                error: Some(msg),
            });
        }
    };

    if !resp.status().is_success() {
        let msg = format!("下载失败（HTTP {}）", resp.status().as_u16());
        let _ = app.emit(
            "updater:progress",
            UpdateDownloadProgressPayload {
                status: "error".into(),
                percent: 0,
                transferred_bytes: 0,
                total_bytes: expected_size,
                file_path: None,
                error: Some(msg.clone()),
            },
        );
        return Ok(DownloadOutcome {
            ok: false,
            file_path: None,
            cancelled: None,
            error: Some(msg),
        });
    }

    let total_bytes = resp.content_length().unwrap_or(expected_size);
    let mut out = File::create(&part_path).map_err(|e| format!("创建临时下载文件失败: {e}"))?;
    let mut stream = resp.bytes_stream();
    let mut transferred: u64 = 0;
    let mut last_emit = Instant::now();

    let _ = app.emit(
        "updater:progress",
        UpdateDownloadProgressPayload {
            status: "downloading".into(),
            percent: 0,
            transferred_bytes: 0,
            total_bytes,
            file_path: None,
            error: None,
        },
    );

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            drop(out);
            let _ = fs::remove_file(&part_path);
            let _ = app.emit(
                "updater:progress",
                UpdateDownloadProgressPayload {
                    status: "cancelled".into(),
                    percent: 0,
                    transferred_bytes: 0,
                    total_bytes,
                    file_path: None,
                    error: None,
                },
            );
            return Ok(DownloadOutcome {
                ok: false,
                file_path: None,
                cancelled: Some(true),
                error: None,
            });
        }

        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                drop(out);
                let _ = fs::remove_file(&part_path);
                let msg = format!("下载中断：{e}");
                let _ = app.emit(
                    "updater:progress",
                    UpdateDownloadProgressPayload {
                        status: "error".into(),
                        percent: 0,
                        transferred_bytes: transferred,
                        total_bytes,
                        file_path: None,
                        error: Some(msg.clone()),
                    },
                );
                return Ok(DownloadOutcome {
                    ok: false,
                    file_path: None,
                    cancelled: None,
                    error: Some(msg),
                });
            }
        };

        if let Err(e) = out.write_all(&chunk) {
            drop(out);
            let _ = fs::remove_file(&part_path);
            let msg = format!("写入磁盘失败：{e}");
            let _ = app.emit(
                "updater:progress",
                UpdateDownloadProgressPayload {
                    status: "error".into(),
                    percent: 0,
                    transferred_bytes: transferred,
                    total_bytes,
                    file_path: None,
                    error: Some(msg.clone()),
                },
            );
            return Ok(DownloadOutcome {
                ok: false,
                file_path: None,
                cancelled: None,
                error: Some(msg),
            });
        }

        transferred += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(120) {
            last_emit = Instant::now();
            let percent = if total_bytes > 0 {
                ((transferred.saturating_mul(100)) / total_bytes).min(99) as u8
            } else {
                0
            };
            let _ = app.emit(
                "updater:progress",
                UpdateDownloadProgressPayload {
                    status: "downloading".into(),
                    percent,
                    transferred_bytes: transferred,
                    total_bytes,
                    file_path: None,
                    error: None,
                },
            );
        }
    }

    let _ = out.flush();
    drop(out);

    if final_path.exists() {
        let _ = fs::remove_file(&final_path);
    }
    if let Err(e) = fs::rename(&part_path, &final_path) {
        let _ = fs::remove_file(&part_path);
        let msg = format!("保存安装包失败: {e}");
        let _ = app.emit(
            "updater:progress",
            UpdateDownloadProgressPayload {
                status: "error".into(),
                percent: 0,
                transferred_bytes: transferred,
                total_bytes,
                file_path: None,
                error: Some(msg.clone()),
            },
        );
        return Ok(DownloadOutcome {
            ok: false,
            file_path: None,
            cancelled: None,
            error: Some(msg),
        });
    }

    let final_str = final_path.to_string_lossy().to_string();
    let _ = app.emit(
        "updater:progress",
        UpdateDownloadProgressPayload {
            status: "completed".into(),
            percent: 100,
            transferred_bytes: transferred,
            total_bytes: if total_bytes > 0 { total_bytes } else { transferred },
            file_path: Some(final_str.clone()),
            error: None,
        },
    );

    Ok(DownloadOutcome {
        ok: true,
        file_path: Some(final_str),
        cancelled: None,
        error: None,
    })
}

#[tauri::command]
pub fn cancel_update_download(updater_state: State<'_, UpdaterState>) {
    updater_state.cancel_flag.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn install_downloaded_update(
    app: AppHandle,
    is_quitting: State<'_, crate::AppLifecycleState>,
    file_path: String,
) -> Result<(), String> {
    let allowed = updates_dir(&app)?
        .canonicalize()
        .map_err(|e| format!("更新目录无效: {e}"))?;
    let target = PathBuf::from(&file_path)
        .canonicalize()
        .map_err(|_| "找不到已下载的安装包，请重新下载".to_string())?;

    if !target.starts_with(&allowed) || !target.exists() {
        return Err("安装包路径校验失败，请重新下载".to_string());
    }

    let open_str = {
        let s = target.to_string_lossy().to_string();
        #[cfg(target_os = "windows")]
        {
            s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
        }
        #[cfg(not(target_os = "windows"))]
        {
            s
        }
    };

    app.opener()
        .open_path(open_str, None::<&str>)
        .map_err(|e| format!("打开安装包失败: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        if target
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("exe"))
            .unwrap_or(false)
        {
            is_quitting.is_quitting.store(true, Ordering::SeqCst);
            let app_clone = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(450));
                app_clone.exit(0);
            });
        }
    }

    #[cfg(not(target_os = "windows"))]
    let _ = is_quitting;

    Ok(())
}
