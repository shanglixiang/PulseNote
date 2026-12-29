mod ai;
mod git_trace;
mod secrets;
mod storage;
mod updater;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::image::Image;
#[cfg(target_os = "macos")]
use tauri::menu::{PredefinedMenuItem, SubmenuBuilder};
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, State, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

#[cfg(target_os = "macos")]
const TRAY_ICON_BYTES: &[u8] = include_bytes!("../icons/trayTemplate@2x.png");
#[cfg(not(target_os = "macos"))]
const TRAY_ICON_BYTES: &[u8] = include_bytes!("../icons/128x128.png");

pub struct AppLifecycleState {
    pub is_quitting: AtomicBool,
    pub pending_alerts: Mutex<HashMap<String, Value>>,
    pub alert_order: Mutex<Vec<String>>,
    pub active_quick_shortcut: Mutex<Option<String>>,
}

impl Default for AppLifecycleState {
    fn default() -> Self {
        Self {
            is_quitting: AtomicBool::new(false),
            pending_alerts: Mutex::new(HashMap::new()),
            alert_order: Mutex::new(Vec::new()),
            active_quick_shortcut: Mutex::new(None),
        }
    }
}

fn default_quick_capture_shortcut() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "Alt+Space"
    }
    #[cfg(not(target_os = "macos"))]
    {
        "Ctrl+Alt+Space"
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NavigatePayload {
    pub section: Option<String>,
    pub todo_id: Option<String>,
}

fn alert_window_label(alert_id: &str) -> String {
    let clean: String = alert_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("alert-{clean}")
}

fn show_or_focus_main(app: &AppHandle, navigate: Option<NavigatePayload>) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        if let Some(nav) = navigate {
            if nav.section.is_some() || nav.todo_id.is_some() {
                let _ = app.emit_to("main", "window:navigateMain", nav);
            }
        }
    }
}

#[cfg(target_os = "macos")]
fn disable_macos_app_nap() {
    use objc2_foundation::{ns_string, NSActivityOptions, NSProcessInfo};
    let process_info = NSProcessInfo::processInfo();
    let options = NSActivityOptions::UserInitiatedAllowingIdleSystemSleep;
    let reason = ns_string!("PulseNote background reminder scheduler");
    let activity = process_info.beginActivityWithOptions_reason(options, reason);
    std::mem::forget(activity);
}

#[cfg(target_os = "macos")]
fn configure_macos_main_webview(win: &tauri::WebviewWindow) {
    let _ = win.with_webview(|webview| unsafe {
        use objc2::runtime::AnyObject;
        use objc2::{msg_send, sel};

        let wk_webview = webview.inner() as *mut AnyObject;
        if wk_webview.is_null() {
            return;
        }

        // Prevent WKWebView from suspending JS timers/tasks when hidden or occluded (macOS 14+)
        let config: *mut AnyObject = msg_send![wk_webview, configuration];
        if !config.is_null() {
            let prefs: *mut AnyObject = msg_send![config, preferences];
            if !prefs.is_null() {
                let responds: bool =
                    msg_send![prefs, respondsToSelector: sel!(setInactiveSchedulingPolicy:)];
                if responds {
                    // WKInactiveSchedulingPolicyNone = 2
                    let _: () = msg_send![prefs, setInactiveSchedulingPolicy: 2isize];
                }
            }
        }

        // Disable window occlusion throttling so background reminders keep evaluating smoothly
        let responds_occ: bool =
            msg_send![wk_webview, respondsToSelector: sel!(_setWindowOcclusionDetectionEnabled:)];
        if responds_occ {
            let _: () = msg_send![wk_webview, _setWindowOcclusionDetectionEnabled: false];
        }
    });
}

fn present_alert_window(app: &AppHandle, win: &tauri::WebviewWindow, is_existing: bool) {
    #[cfg(target_os = "macos")]
    {
        let _ = is_existing;
        let win_clone = win.clone();
        let _ = app.run_on_main_thread(move || {
            if let Ok(ns_win_ptr) = win_clone.ns_window() {
                if ns_win_ptr.is_null() {
                    return;
                }
                unsafe {
                    use objc2_app_kit::{NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior};
                    let ns_window = &*(ns_win_ptr as *const NSWindow);
                    ns_window.setLevel(NSStatusWindowLevel);
                    ns_window.setCollectionBehavior(
                        NSWindowCollectionBehavior::CanJoinAllSpaces
                            | NSWindowCollectionBehavior::FullScreenAuxiliary
                            | NSWindowCollectionBehavior::Stationary
                            | NSWindowCollectionBehavior::IgnoresCycle,
                    );
                    ns_window.setHidesOnDeactivate(false);
                    ns_window.setCanHide(false);
                    ns_window.orderFrontRegardless();
                }
            }
        });
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        let _ = win.set_always_on_top(true);
        if is_existing {
            let _ = win.show();
        }
    }
}

fn active_monitor_for_alerts(app: &AppHandle) -> Option<tauri::Monitor> {
    if let Ok(cursor) = app.cursor_position() {
        if let Ok(Some(mon)) = app.monitor_from_point(cursor.x, cursor.y) {
            return Some(mon);
        }
    }
    app.primary_monitor().ok().flatten()
}

fn toggle_tray_popover(app: &AppHandle, icon_rect: Rect) {
    if let Some(win) = app.get_webview_window("tray") {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
            return;
        }
        position_tray_window(app, &win, icon_rect);
        let _ = win.show();
        let _ = win.set_focus();
        return;
    }

    let builder = WebviewWindowBuilder::new(app, "tray", WebviewUrl::App("index.html#tray".into()))
        .title("轻笺速记")
        .inner_size(376.0, 500.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(!cfg!(target_os = "macos"))
        .visible(false);

    if let Ok(win) = builder.build() {
        let win_clone = win.clone();
        win.on_window_event(move |event| {
            if let WindowEvent::Focused(false) = event {
                let _ = win_clone.hide();
            }
        });
        position_tray_window(app, &win, icon_rect);
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn position_tray_window(app: &AppHandle, win: &tauri::WebviewWindow, icon_rect: Rect) {
    let win_scale = win.scale_factor().unwrap_or(1.0);
    let phys_pos = icon_rect.position.to_physical::<f64>(win_scale);
    let monitor = app
        .monitor_from_point(phys_pos.x, phys_pos.y)
        .ok()
        .flatten()
        .or_else(|| active_monitor_for_alerts(app));

    let m_scale = monitor
        .as_ref()
        .map(|m| m.scale_factor())
        .unwrap_or(win_scale);
    let pos = icon_rect.position.to_logical::<f64>(m_scale);
    let size = icon_rect.size.to_logical::<f64>(m_scale);
    let win_w = 376.0;
    let win_h = 500.0;

    let mut x = pos.x + size.width / 2.0 - win_w / 2.0;
    let mut y = pos.y + size.height + 6.0;

    if let Some(monitor) = monitor {
        let wa = monitor.work_area();
        let wa_x = wa.position.x as f64 / m_scale;
        let wa_y = wa.position.y as f64 / m_scale;
        let wa_w = wa.size.width as f64 / m_scale;
        let wa_h = wa.size.height as f64 / m_scale;

        #[cfg(target_os = "windows")]
        if pos.y > wa_y + wa_h / 2.0 {
            y = pos.y - win_h - 8.0;
        }

        x = x.clamp(wa_x + 8.0, (wa_x + wa_w - win_w - 8.0).max(wa_x + 8.0));
        y = y.clamp(wa_y + 8.0, (wa_y + wa_h - win_h - 8.0).max(wa_y + 8.0));
    }

    let _ = win.set_position(LogicalPosition::new(x, y));
}

fn position_quick_capture_window(app: &AppHandle, win: &tauri::WebviewWindow) {
    let win_w = 600.0;
    let win_h = 248.0;
    let (wa_x, wa_y, wa_w, wa_h) = if let Some(monitor) = active_monitor_for_alerts(app) {
        let scale = monitor.scale_factor();
        let wa = monitor.work_area();
        (
            wa.position.x as f64 / scale,
            wa.position.y as f64 / scale,
            wa.size.width as f64 / scale,
            wa.size.height as f64 / scale,
        )
    } else {
        (0.0, 28.0, 1440.0, 860.0)
    };

    let x = (wa_x + (wa_w - win_w) / 2.0).clamp(wa_x + 12.0, (wa_x + wa_w - win_w - 12.0).max(wa_x + 12.0));
    let ideal_y = wa_y + (wa_h * 0.21).clamp(48.0, 210.0);
    let y = ideal_y.clamp(wa_y + 12.0, (wa_y + wa_h - win_h - 12.0).max(wa_y + 12.0));
    let _ = win.set_position(LogicalPosition::new(x, y));
}

#[cfg(target_os = "macos")]
fn configure_quick_capture_macos(app: &AppHandle, win: &tauri::WebviewWindow) {
    let win_clone = win.clone();
    let _ = app.run_on_main_thread(move || {
        if let Ok(ns_win_ptr) = win_clone.ns_window() {
            if ns_win_ptr.is_null() {
                return;
            }
            unsafe {
                use objc2_app_kit::{NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior};
                let ns_window = &*(ns_win_ptr as *const NSWindow);
                ns_window.setLevel(NSStatusWindowLevel);
                ns_window.setCollectionBehavior(
                    NSWindowCollectionBehavior::MoveToActiveSpace
                        | NSWindowCollectionBehavior::FullScreenAuxiliary
                        | NSWindowCollectionBehavior::IgnoresCycle,
                );
            }
        }
    });
}

fn show_quick_capture_window(app: &AppHandle, toggle: bool) {
    if let Some(tray) = app.get_webview_window("tray") {
        let _ = tray.hide();
    }

    if let Some(win) = app.get_webview_window("quick-capture") {
        if toggle && win.is_visible().unwrap_or(false) {
            let _ = win.hide();
            return;
        }
        position_quick_capture_window(app, &win);
        #[cfg(target_os = "macos")]
        configure_quick_capture_macos(app, &win);
        let _ = win.show();
        let _ = win.set_focus();
        let _ = app.emit_to("quick-capture", "quick-capture:opened", ());
        return;
    }

    let builder = WebviewWindowBuilder::new(
        app,
        "quick-capture",
        WebviewUrl::App("index.html#quick-capture".into()),
    )
    .title("轻笺速记")
    .inner_size(600.0, 248.0)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(!cfg!(target_os = "macos"))
    .visible(false);
    #[cfg(target_os = "macos")]
    let builder = builder.accept_first_mouse(true);

    if let Ok(win) = builder.build() {
        let win_clone = win.clone();
        win.on_window_event(move |event| {
            if let WindowEvent::Focused(false) = event {
                let _ = win_clone.hide();
            }
        });
        position_quick_capture_window(app, &win);
        #[cfg(target_os = "macos")]
        configure_quick_capture_macos(app, &win);
        let _ = win.show();
        let _ = win.set_focus();
        let _ = app.emit_to("quick-capture", "quick-capture:opened", ());
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn apply_global_quick_capture_shortcut(
    app: &AppHandle,
    enabled: bool,
    raw_shortcut: &str,
) -> Result<String, String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    if let Ok(mut slot) = app.state::<AppLifecycleState>().active_quick_shortcut.lock() {
        *slot = None;
    }

    if !enabled {
        return Ok(String::new());
    }

    let effective = {
        let trimmed = raw_shortcut.trim();
        if trimmed.is_empty() {
            default_quick_capture_shortcut().to_string()
        } else {
            trimmed.to_string()
        }
    };

    gs.on_shortcut(effective.as_str(), move |app_handle, _shortcut, event| {
        if event.state() == ShortcutState::Pressed {
            show_quick_capture_window(app_handle, true);
        }
    })
    .map_err(|e| {
        format!(
            "全局快捷键「{effective}」注册失败（可能与其他软件冲突或格式无效）：{e}"
        )
    })?;

    if let Ok(mut slot) = app.state::<AppLifecycleState>().active_quick_shortcut.lock() {
        *slot = Some(effective.clone());
    }
    Ok(effective)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn apply_global_quick_capture_shortcut(
    _app: &AppHandle,
    _enabled: bool,
    _raw_shortcut: &str,
) -> Result<String, String> {
    Ok(String::new())
}

fn reposition_alert_windows(app: &AppHandle, state: &AppLifecycleState) {
    let order = match state.alert_order.lock() {
        Ok(g) => g.clone(),
        Err(_) => return,
    };

    let (wa_x, wa_y, wa_w, wa_h) = if let Some(monitor) = active_monitor_for_alerts(app) {
        let scale = monitor.scale_factor();
        let wa = monitor.work_area();
        (
            wa.position.x as f64 / scale,
            wa.position.y as f64 / scale,
            wa.size.width as f64 / scale,
            wa.size.height as f64 / scale,
        )
    } else {
        (0.0, 28.0, 1440.0, 860.0)
    };

    let mut offset_y = wa_y + 18.0;
    for id in order {
        let label = alert_window_label(&id);
        if let Some(win) = app.get_webview_window(&label) {
            let scale = win.scale_factor().unwrap_or(1.0);
            let size = win
                .outer_size()
                .map(|s| LogicalSize::new(s.width as f64 / scale, s.height as f64 / scale))
                .unwrap_or(LogicalSize::new(416.0, 235.0));
            let x = (wa_x + wa_w - size.width - 18.0).max(wa_x + 12.0);
            let max_y = (wa_y + wa_h - size.height - 12.0).max(wa_y + 18.0);
            let clamped_y = offset_y.min(max_y);
            let _ = win.set_position(LogicalPosition::new(x, clamped_y));
            offset_y += size.height + 10.0;
        }
    }
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
fn reveal_data_folder(app: AppHandle, custom_folder: Option<String>) -> Result<(), String> {
    let dir = storage::active_data_dir(&app, custom_folder.as_deref())?;
    storage::ensure_dir(&dir)?;
    let clean_dir = storage::normalize_fs_path(&dir);
    app.opener()
        .open_path(clean_dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("打开文件夹失败: {e}"))
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("仅允许打开 http/https 链接".to_string());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("打开链接失败: {e}"))
}

#[tauri::command]
async fn pick_folder(
    app: AppHandle,
    window: tauri::WebviewWindow,
    title: Option<String>,
    initial_dir: Option<String>,
) -> Option<String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    // On Windows, rfd::AsyncFileDialog runs IModalWindow::Show on a worker thread; passing the main
    // WebView2 HWND as parent across threads can cause hangs or silently hide the picker.
    #[cfg(not(target_os = "windows"))]
    let mut builder = app.dialog().file().set_parent(&window);
    #[cfg(target_os = "windows")]
    let mut builder = {
        let _ = &window;
        app.dialog().file()
    };
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    if let Some(dir_str) = initial_dir {
        let clean = storage::sanitize_folder_path_str(&dir_str);
        if !clean.is_empty() {
            let p: std::path::PathBuf = std::path::PathBuf::from(&clean).components().collect();
            #[cfg(target_os = "windows")]
            let use_initial = {
                let is_default_appdata = storage::default_data_dir(&app)
                    .map(|d| d.to_string_lossy().eq_ignore_ascii_case(&p.to_string_lossy()))
                    .unwrap_or(false);
                !is_default_appdata && p.is_dir() && std::fs::read_dir(&p).is_ok()
            };
            #[cfg(not(target_os = "windows"))]
            let use_initial = p.is_dir();
            if use_initial {
                builder = builder.set_directory(p);
            }
        }
    }
    builder.pick_folder(move |fp| {
        let path = fp
            .and_then(|p| p.into_path().ok())
            .map(|p| storage::normalize_fs_path(&p).to_string_lossy().to_string());
        let _ = tx.send(path);
    });
    rx.await.ok().flatten()
}

#[tauri::command]
async fn pick_files(
    app: AppHandle,
    window: tauri::WebviewWindow,
    title: Option<String>,
    extensions: Option<Vec<String>>,
    multi: Option<bool>,
    filter_name: Option<String>,
) -> Vec<String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    #[cfg(not(target_os = "windows"))]
    let mut builder = app.dialog().file().set_parent(&window);
    #[cfg(target_os = "windows")]
    let mut builder = {
        let _ = &window;
        app.dialog().file()
    };
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    if let Some(exts) = extensions {
        let refs: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
        let label = filter_name.as_deref().unwrap_or("支持的文件");
        builder = builder.add_filter(label, &refs);
    }
    if multi.unwrap_or(true) {
        builder.pick_files(move |fps| {
            let paths = fps
                .unwrap_or_default()
                .into_iter()
                .filter_map(|p| p.into_path().ok())
                .map(|p| storage::normalize_fs_path(&p).to_string_lossy().to_string())
                .collect();
            let _ = tx.send(paths);
        });
    } else {
        builder.pick_file(move |fp| {
            let paths = fp
                .and_then(|p| p.into_path().ok())
                .map(|p| vec![storage::normalize_fs_path(&p).to_string_lossy().to_string()])
                .unwrap_or_default();
            let _ = tx.send(paths);
        });
    }
    rx.await.unwrap_or_default()
}

#[tauri::command]
async fn save_file_dialog(
    app: AppHandle,
    window: tauri::WebviewWindow,
    title: Option<String>,
    default_name: Option<String>,
    extensions: Option<Vec<String>>,
    filter_name: Option<String>,
) -> Option<String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    #[cfg(not(target_os = "windows"))]
    let mut builder = app.dialog().file().set_parent(&window);
    #[cfg(target_os = "windows")]
    let mut builder = {
        let _ = &window;
        app.dialog().file()
    };
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    if let Some(name) = default_name {
        if !name.trim().is_empty() {
            builder = builder.set_file_name(name.trim());
        }
    }
    if let Some(exts) = extensions {
        let refs: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
        let label = filter_name.as_deref().unwrap_or("JSON 备份文件");
        builder = builder.add_filter(label, &refs);
    }
    builder.save_file(move |fp| {
        let path = fp
            .and_then(|p| p.into_path().ok())
            .map(|p| storage::normalize_fs_path(&p).to_string_lossy().to_string());
        let _ = tx.send(path);
    });
    rx.await.ok().flatten()
}

#[tauri::command]
fn show_system_notification(app: AppHandle, title: String, body: String) {
    let _ = app.notification().builder().title(title).body(body).show();
}

#[tauri::command]
fn show_floating_alert(
    app: AppHandle,
    state: State<'_, AppLifecycleState>,
    payload: Value,
) -> Result<(), String> {
    let id = payload
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "缺少 alert id".to_string())?
        .to_string();

    let kind = payload.get("type").and_then(|v| v.as_str()).unwrap_or("todo");
    let height = match kind {
        "morningBriefing" => 305.0,
        "weeklySummaryPrompt" => 235.0,
        _ => 230.0,
    };

    if let Ok(mut map) = state.pending_alerts.lock() {
        map.insert(id.clone(), payload);
    }
    if let Ok(mut order) = state.alert_order.lock() {
        if !order.contains(&id) {
            order.push(id.clone());
        }
    }

    let label = alert_window_label(&id);
    if let Some(existing) = app.get_webview_window(&label) {
        reposition_alert_windows(&app, &state);
        present_alert_window(&app, &existing, true);
        return Ok(());
    }

    let (init_x, init_y) = if let Some(monitor) = active_monitor_for_alerts(&app) {
        let scale = monitor.scale_factor();
        let wa = monitor.work_area();
        let wa_x = wa.position.x as f64 / scale;
        let wa_y = wa.position.y as f64 / scale;
        let wa_w = wa.size.width as f64 / scale;
        ((wa_x + wa_w - 416.0 - 18.0).max(wa_x + 12.0), wa_y + 18.0)
    } else {
        (1006.0, 46.0)
    };

    let url = format!("index.html#alert/{}", id);
    let builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .title("轻笺提醒")
        .position(init_x, init_y)
        .inner_size(416.0, height)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(!cfg!(target_os = "macos"))
        .visible_on_all_workspaces(true)
        .focused(false)
        .visible(!cfg!(target_os = "macos"));
    #[cfg(target_os = "macos")]
    let builder = builder.accept_first_mouse(true);
    let win = builder
        .build()
        .map_err(|e| format!("创建强提醒弹窗失败: {e}"))?;

    let app_clone = app.clone();
    let id_clone = id.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            let st = app_clone.state::<AppLifecycleState>();
            if let Ok(mut map) = st.pending_alerts.lock() {
                map.remove(&id_clone);
            }
            if let Ok(mut order) = st.alert_order.lock() {
                order.retain(|x| x != &id_clone);
            }
            reposition_alert_windows(&app_clone, &st);
        }
    });

    reposition_alert_windows(&app, &state);
    present_alert_window(&app, &win, false);
    Ok(())
}

#[tauri::command]
fn dismiss_floating_alert(
    app: AppHandle,
    state: State<'_, AppLifecycleState>,
    alert_id: String,
) {
    let label = alert_window_label(&alert_id);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.close();
    }
    if let Ok(mut map) = state.pending_alerts.lock() {
        map.remove(&alert_id);
    }
    if let Ok(mut order) = state.alert_order.lock() {
        order.retain(|x| x != &alert_id);
    }
    reposition_alert_windows(&app, &state);
}

#[tauri::command]
fn get_pending_alert(
    app: AppHandle,
    state: State<'_, AppLifecycleState>,
    alert_id: String,
) -> Option<Value> {
    let payload = state
        .pending_alerts
        .lock()
        .ok()
        .and_then(|map| map.get(&alert_id).cloned());
    #[cfg(target_os = "macos")]
    if payload.is_some() {
        let label = alert_window_label(&alert_id);
        if let Some(win) = app.get_webview_window(&label) {
            present_alert_window(&app, &win, true);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
    payload
}

#[tauri::command]
fn send_alert_action(
    app: AppHandle,
    state: State<'_, AppLifecycleState>,
    action: Value,
) {
    let alert_id = action
        .get("alertId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if action.get("kind").and_then(|v| v.as_str()) == Some("openMain") {
        let nav = NavigatePayload {
            section: action
                .get("section")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            todo_id: action
                .get("todoId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
        };
        if let Some(id) = alert_id {
            dismiss_floating_alert(app.clone(), state, id);
        }
        show_or_focus_main(&app, Some(nav));
        return;
    }

    // Emit to main window before dismissing the HUD so the action is reliably delivered
    let _ = app.emit_to("main", "alert:actionFromHud", action);

    if let Some(id) = alert_id {
        dismiss_floating_alert(app.clone(), state, id);
    }
}

#[tauri::command]
fn update_tray_badge(app: AppHandle, count: u32, show_count: bool) {
    if let Some(tray) = app.tray_by_id("main-tray") {
        #[cfg(target_os = "macos")]
        {
            let title = if show_count && count > 0 {
                format!(" {count}")
            } else {
                String::new()
            };
            let _ = tray.set_title(Some(title));
        }
        #[cfg(not(target_os = "macos"))]
        let _ = show_count;

        let tip = if count > 0 {
            format!("轻笺 PulseNote · 今日还有 {count} 项待办")
        } else {
            "轻笺 PulseNote · 今日待办已清空".to_string()
        };
        let _ = tray.set_tooltip(Some(tip));
    }
}

#[tauri::command]
fn broadcast_state_update(app: AppHandle, sender_label: String, payload: Value) {
    for target in ["main", "tray", "quick-capture"] {
        if target == sender_label {
            continue;
        }
        if app.get_webview_window(target).is_some() {
            let _ = app.emit_to(target, "sync:stateUpdate", payload.clone());
        }
    }
}

#[tauri::command]
fn show_main_window(app: AppHandle, navigate: Option<NavigatePayload>) {
    if let Some(tray) = app.get_webview_window("tray") {
        let _ = tray.hide();
    }
    if let Some(qc) = app.get_webview_window("quick-capture") {
        let _ = qc.hide();
    }
    show_or_focus_main(&app, navigate);
}

#[tauri::command]
fn hide_tray_window(app: AppHandle) {
    if let Some(tray) = app.get_webview_window("tray") {
        let _ = tray.hide();
    }
}

#[tauri::command]
fn open_quick_capture(app: AppHandle) {
    show_quick_capture_window(&app, false);
}

#[tauri::command]
fn hide_quick_capture(app: AppHandle) {
    if let Some(qc) = app.get_webview_window("quick-capture") {
        let _ = qc.hide();
    }
}

#[tauri::command]
fn set_global_quick_capture_shortcut(
    app: AppHandle,
    enabled: bool,
    shortcut: String,
) -> Result<String, String> {
    apply_global_quick_capture_shortcut(&app, enabled, &shortcut)
}

#[tauri::command]
fn set_launch_at_login(app: AppHandle, enabled: bool) -> bool {
    let autostart = app.autolaunch();
    let res = if enabled {
        autostart.enable()
    } else {
        autostart.disable()
    };
    if res.is_err() {
        return false;
    }
    autostart.is_enabled().unwrap_or(enabled)
}

#[tauri::command]
fn quit_app(app: AppHandle, state: State<'_, AppLifecycleState>) {
    state.is_quitting.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[cfg(target_os = "macos")]
fn setup_macos_menu(app: &AppHandle) -> tauri::Result<()> {
    let check_updates = MenuItemBuilder::with_id("menu_check_updates", "检查更新...").build(app)?;
    let quit_item = MenuItemBuilder::with_id("menu_quit", "退出轻笺")
        .accelerator("Cmd+Q")
        .build(app)?;
    let open_main = MenuItemBuilder::with_id("menu_open_main", "打开主窗口")
        .accelerator("Cmd+1")
        .build(app)?;
    let quick_cap = MenuItemBuilder::with_id("menu_quick_capture", "悬浮速记条").build(app)?;

    let app_sub = SubmenuBuilder::new(app, "轻笺 PulseNote")
        .item(&PredefinedMenuItem::about(app, Some("关于轻笺 PulseNote"), None)?)
        .item(&check_updates)
        .separator()
        .item(&PredefinedMenuItem::services(app, Some("服务"))?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, Some("隐藏轻笺"))?)
        .item(&PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?)
        .item(&PredefinedMenuItem::show_all(app, Some("全部显示"))?)
        .separator()
        .item(&quit_item)
        .build()?;

    let file_sub = SubmenuBuilder::new(app, "文件")
        .item(&open_main)
        .item(&quick_cap)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, Some("关闭窗口"))?)
        .build()?;

    let edit_sub = SubmenuBuilder::new(app, "编辑")
        .item(&PredefinedMenuItem::undo(app, Some("撤销"))?)
        .item(&PredefinedMenuItem::redo(app, Some("重做"))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some("剪切"))?)
        .item(&PredefinedMenuItem::copy(app, Some("复制"))?)
        .item(&PredefinedMenuItem::paste(app, Some("粘贴"))?)
        .item(&PredefinedMenuItem::select_all(app, Some("全选"))?)
        .build()?;

    let view_sub = SubmenuBuilder::new(app, "视图")
        .item(&PredefinedMenuItem::fullscreen(app, Some("进入全屏幕"))?)
        .build()?;

    let window_sub = SubmenuBuilder::new(app, "窗口")
        .item(&PredefinedMenuItem::minimize(app, Some("最小化"))?)
        .item(&PredefinedMenuItem::maximize(app, Some("缩放"))?)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, Some("关闭窗口"))?)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_sub, &file_sub, &edit_sub, &view_sub, &window_sub])
        .build()?;

    app.set_menu(menu)?;
    app.on_menu_event(|app_handle, event| match event.id().as_ref() {
        "menu_open_main" => show_or_focus_main(app_handle, None),
        "menu_quick_capture" => show_quick_capture_window(app_handle, false),
        "menu_check_updates" => {
            show_or_focus_main(app_handle, None);
            let _ = app_handle.emit_to("main", "app:openUpdateCheck", ());
        }
        "menu_quit" => {
            let st = app_handle.state::<AppLifecycleState>();
            st.is_quitting.store(true, Ordering::SeqCst);
            app_handle.exit(0);
        }
        _ => {}
    });

    Ok(())
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let quick_capture = MenuItemBuilder::with_id("tray_quick_capture", "呼出悬浮速记条").build(app)?;
    let open_main = MenuItemBuilder::with_id("tray_open_main", "打开轻笺主窗口").build(app)?;
    let morning = MenuItemBuilder::with_id("tray_morning", "立即预览早间待办简报").build(app)?;
    let updates = MenuItemBuilder::with_id("tray_check_updates", "检查新版本更新...").build(app)?;
    let quit = MenuItemBuilder::with_id("tray_quit", "退出轻笺").build(app)?;

    let tray_menu = MenuBuilder::new(app)
        .items(&[&quick_capture, &open_main, &morning, &updates])
        .separator()
        .item(&quit)
        .build()?;

    #[cfg(target_os = "macos")]
    let icon = Image::from_bytes(TRAY_ICON_BYTES)?;
    #[cfg(not(target_os = "macos"))]
    let icon = match app.default_window_icon() {
        Some(default_icon) => Image::new_owned(
            default_icon.rgba().to_vec(),
            default_icon.width(),
            default_icon.height(),
        ),
        None => Image::from_bytes(TRAY_ICON_BYTES)?,
    };

    let builder = TrayIconBuilder::with_id("main-tray");
    #[cfg(target_os = "macos")]
    let builder = builder.icon_templated(icon);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.icon(icon);

    let builder = builder
        .tooltip("轻笺 PulseNote · 点击速记与查看今日待办")
        .menu(&tray_menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app_handle, event| match event.id().as_ref() {
            "tray_quick_capture" => show_quick_capture_window(app_handle, false),
            "tray_open_main" => show_or_focus_main(app_handle, None),
            "tray_morning" => {
                let _ = app_handle.emit_to("main", "app:triggerMorningBriefing", ());
            }
            "tray_check_updates" => {
                show_or_focus_main(app_handle, None);
                let _ = app_handle.emit_to("main", "app:openUpdateCheck", ());
            }
            "tray_quit" => {
                let st = app_handle.state::<AppLifecycleState>();
                st.is_quitting.store(true, Ordering::SeqCst);
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                toggle_tray_popover(tray.app_handle(), rect);
            }
        });

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(AppLifecycleState::default())
        .manage(secrets::SecretState::default())
        .manage(storage::StorageState::default())
        .manage(updater::UpdaterState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_or_focus_main(app, None);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let handle = app.handle();

            #[cfg(target_os = "macos")]
            {
                disable_macos_app_nap();
                let _ = setup_macos_menu(handle);
            }

            let _ = setup_tray(handle);

            // Register global quick-capture shortcut immediately from saved settings (default enabled)
            let (qc_enabled, qc_shortcut) = storage::default_data_dir(handle)
                .ok()
                .and_then(|dir| std::fs::read_to_string(dir.join("settings.json")).ok())
                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                .map(|v| {
                    let en = v
                        .get("globalQuickCaptureEnabled")
                        .and_then(|x| x.as_bool())
                        .unwrap_or(true);
                    let sc = v
                        .get("globalQuickCaptureShortcut")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    (en, sc)
                })
                .unwrap_or((true, String::new()));
            let _ = apply_global_quick_capture_shortcut(handle, qc_enabled, &qc_shortcut);

            // Hide main window to tray instead of quitting unless user explicitly chose Quit
            if let Some(main_win) = app.get_webview_window("main") {
                #[cfg(target_os = "macos")]
                configure_macos_main_webview(&main_win);

                let app_handle = handle.clone();
                let win_clone = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        let st = app_handle.state::<AppLifecycleState>();
                        if !st.is_quitting.load(Ordering::SeqCst) {
                            api.prevent_close();
                            let _ = win_clone.hide();
                        }
                    }
                });
            }

            // Native background ticker so scheduled reminders fire on time even when the main
            // WebView is hidden, minimized, or occluded behind other apps.
            let ticker_handle = handle.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(5));
                let st = ticker_handle.state::<AppLifecycleState>();
                if st.is_quitting.load(Ordering::SeqCst) {
                    break;
                }
                if ticker_handle.get_webview_window("main").is_some() {
                    let _ = ticker_handle.emit_to("main", "reminder:tick", ());
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            storage::load_raw_workspace,
            storage::read_workspace_at_folder,
            storage::save_workspace_json,
            storage::save_settings_json,
            storage::export_workspace_backup,
            storage::read_workspace_backup_file,
            storage::read_markdown_files,
            storage::write_text_files,
            storage::webdav_request,
            ai::ai_chat_completion,
            git_trace::detect_git_repos,
            git_trace::scan_git_commits,
            updater::fetch_latest_github_release,
            updater::download_update_file,
            updater::cancel_update_download,
            updater::install_downloaded_update,
            get_app_version,
            reveal_data_folder,
            open_external_url,
            pick_folder,
            pick_files,
            save_file_dialog,
            show_system_notification,
            show_floating_alert,
            dismiss_floating_alert,
            get_pending_alert,
            send_alert_action,
            update_tray_badge,
            broadcast_state_update,
            show_main_window,
            hide_tray_window,
            open_quick_capture,
            hide_quick_capture,
            set_global_quick_capture_shortcut,
            set_launch_at_login,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PulseNote Tauri application");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            show_or_focus_main(app_handle, None);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}
