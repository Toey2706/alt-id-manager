// Alt ID Manager: the overlay. A small always-on-top panel in a corner of the
// screen (`index.html?view=overlay`, src/fork/ForkOverlayWindow.tsx), opened
// and closed with Ctrl+Shift+O or from Settings › App. It only reads: AFK
// mode, the accounts in game, reconnects and recent drops.
//
// The upstream overlay is PRO and not in the public source; the window label
// "overlay", its capability (capabilities/overlay.json) and the `?view=overlay`
// entry were already there. Settings: `Overlay.Corner` (top-right default),
// `Overlay.Opacity` (30-100, background only) and `Overlay.Shortcut`.
// `include!`-d by lib.rs.

const FORK_OVERLAY_LABEL: &str = "overlay";
const FORK_OVERLAY_SIZE: (f64, f64) = (300.0, 380.0);
/// Distance from the screen edges, in logical pixels.
const FORK_OVERLAY_MARGIN: f64 = 16.0;

/// Where the overlay goes in the work area of the primary monitor (physical
/// pixels). Pure, so the corners are tested.
pub(crate) fn fork_overlay_position(
    corner: &str,
    area: (i32, i32, u32, u32),
    window: (u32, u32),
    margin: i32,
) -> (i32, i32) {
    let (ax, ay, aw, ah) = area;
    let (ww, wh) = (window.0 as i32, window.1 as i32);
    let left = ax + margin;
    let right = ax + aw as i32 - ww - margin;
    let top = ay + margin;
    let bottom = ay + ah as i32 - wh - margin;
    match corner.trim() {
        "top-left" => (left, top),
        "bottom-left" => (left, bottom),
        "bottom-right" => (right, bottom),
        _ => (right, top),
    }
}

fn fork_place_overlay(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    let corner = app.state::<SettingsStore>().get_string("Overlay", "Corner");
    let Some(monitor) = window.primary_monitor().ok().flatten() else { return };
    let area = monitor.work_area();
    let Ok(size) = window.outer_size() else { return };
    let margin = (FORK_OVERLAY_MARGIN * monitor.scale_factor()).round() as i32;
    let (x, y) = fork_overlay_position(
        &corner,
        (area.position.x, area.position.y, area.size.width, area.size.height),
        (size.width, size.height),
        margin,
    );
    let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
}

/// Opens the overlay, or closes it when it is open. Returns whether it is open.
fn fork_toggle_overlay(app: &tauri::AppHandle) -> Result<bool, String> {
    if !fork_extras_on() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::Overlay));
    }
    if let Some(window) = app.get_webview_window(FORK_OVERLAY_LABEL) {
        window.destroy().map_err(|e| e.to_string())?;
        return Ok(false);
    }
    let window = tauri::WebviewWindowBuilder::new(
        app,
        FORK_OVERLAY_LABEL,
        tauri::WebviewUrl::App("index.html?view=overlay".into()),
    )
    .title("Alt ID Manager overlay")
    .inner_size(FORK_OVERLAY_SIZE.0, FORK_OVERLAY_SIZE.1)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .visible(false)
    .build()
    .map_err(|e| e.to_string())?;
    fork_place_overlay(app, &window);
    // "Hide from recordings" covers the overlay too.
    let _ = fork_apply_capture_privacy(app);
    window.show().map_err(|e| e.to_string())?;
    Ok(true)
}

/// Settings › App and the overlay's own X.
#[tauri::command(async)]
fn fork_overlay_toggle(app: tauri::AppHandle) -> Result<bool, String> {
    fork_toggle_overlay(&app)
}

#[tauri::command]
fn fork_overlay_is_open(app: tauri::AppHandle) -> bool {
    app.get_webview_window(FORK_OVERLAY_LABEL).is_some()
}

/// After the corner changes: move the open overlay there.
#[tauri::command]
fn fork_overlay_replace(app: tauri::AppHandle) {
    if let Some(window) = app.get_webview_window(FORK_OVERLAY_LABEL) {
        fork_place_overlay(&app, &window);
    }
}

// ── Ctrl+Shift+O ────────────────────────────────────────────────────────────

/// The hotkey thread's id, to tell it to register or unregister the shortcut.
#[cfg(target_os = "windows")]
static FORK_HOTKEY_THREAD: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
#[cfg(target_os = "windows")]
const FORK_HOTKEY_ID: i32 = 0x4F4F;
/// Thread message: wParam 1 = register, 0 = unregister.
#[cfg(target_os = "windows")]
const FORK_HOTKEY_SET: u32 = windows_sys::Win32::UI::WindowsAndMessaging::WM_APP + 0x4F;

/// A thread of its own with a message loop: `RegisterHotKey` posts WM_HOTKEY
/// to the thread that registered it. Only `Overlay.Shortcut` (on by default)
/// keeps Ctrl+Shift+O taken; turning it off frees the combination.
#[cfg(target_os = "windows")]
fn fork_start_overlay_hotkey(app: tauri::AppHandle) {
    if !fork_extras_on() {
        return;
    }
    let wanted = app.state::<SettingsStore>().get_string("Overlay", "Shortcut").trim() != "false";
    std::thread::Builder::new()
        .name("overlay-hotkey".into())
        .spawn(move || {
            use windows_sys::Win32::System::Threading::GetCurrentThreadId;
            use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
                RegisterHotKey, UnregisterHotKey, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT,
            };
            use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};
            // SAFETY: plain Win32 calls on this thread; `msg` lives on the stack.
            unsafe {
                FORK_HOTKEY_THREAD.store(GetCurrentThreadId(), std::sync::atomic::Ordering::SeqCst);
                let register = || {
                    RegisterHotKey(std::ptr::null_mut(), FORK_HOTKEY_ID, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT, 'O' as u32)
                        != 0
                };
                let mut registered = wanted && register();
                if wanted && !registered {
                    eprintln!("[overlay] Ctrl+Shift+O is taken by another program");
                }
                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    if msg.message == WM_HOTKEY && msg.wParam as i32 == FORK_HOTKEY_ID {
                        let app = app.clone();
                        std::thread::spawn(move || {
                            if let Err(e) = fork_toggle_overlay(&app) {
                                eprintln!("[overlay] {e}");
                            }
                        });
                    } else if msg.message == FORK_HOTKEY_SET {
                        if msg.wParam == 1 && !registered {
                            registered = register();
                        } else if msg.wParam == 0 && registered {
                            UnregisterHotKey(std::ptr::null_mut(), FORK_HOTKEY_ID);
                            registered = false;
                        }
                    }
                }
            }
        })
        .map(|_| ())
        .unwrap_or_else(|e| eprintln!("[overlay] hotkey thread: {e}"));
}

/// Settings › App: the shortcut on or off, right away.
#[tauri::command]
fn fork_overlay_set_shortcut(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    app.state::<SettingsStore>().set("Overlay", "Shortcut", if on { "true" } else { "false" })?;
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::PostThreadMessageW;
        let thread = FORK_HOTKEY_THREAD.load(std::sync::atomic::Ordering::SeqCst);
        if thread != 0 {
            // SAFETY: posting a message to our own thread; no pointers.
            unsafe {
                PostThreadMessageW(thread, FORK_HOTKEY_SET, usize::from(on), 0);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod fork_overlay_tests {
    use super::*;

    #[test]
    fn the_overlay_goes_to_the_chosen_corner_of_the_work_area() {
        // Work area 1920x1040 at (0,0) (taskbar below), window 300x380, margin 16.
        let area = (0, 0, 1920, 1040);
        assert_eq!(fork_overlay_position("top-right", area, (300, 380), 16), (1604, 16));
        assert_eq!(fork_overlay_position("top-left", area, (300, 380), 16), (16, 16));
        assert_eq!(fork_overlay_position("bottom-left", area, (300, 380), 16), (16, 644));
        assert_eq!(fork_overlay_position("bottom-right", area, (300, 380), 16), (1604, 644));
        // Unknown or empty: top-right.
        assert_eq!(fork_overlay_position("", area, (300, 380), 16), (1604, 16));
        // A monitor that does not start at 0,0.
        assert_eq!(fork_overlay_position("top-left", (-1920, 40, 1920, 1000), (300, 380), 16), (-1904, 56));
    }
}

// ── Live window ─────────────────────────────────────────────────────────────

/// Alt ID Manager: the Live window (`index.html?view=live`): every account's
/// window in a grid, refreshed about once a second through `window_snapshot`.
/// Opens it, or closes it when open. Returns whether it is open.
#[tauri::command(async)]
fn fork_live_toggle(app: tauri::AppHandle) -> Result<bool, String> {
    if !fork_extras_on() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::Live));
    }
    if let Some(window) = app.get_webview_window("live") {
        window.destroy().map_err(|e| e.to_string())?;
        return Ok(false);
    }
    tauri::WebviewWindowBuilder::new(&app, "live", tauri::WebviewUrl::App("index.html?view=live".into()))
        .title("Alt ID Manager Live")
        .inner_size(1100.0, 680.0)
        .min_inner_size(480.0, 320.0)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = fork_apply_capture_privacy(&app);
    Ok(true)
}

#[tauri::command]
fn fork_live_is_open(app: tauri::AppHandle) -> bool {
    app.get_webview_window("live").is_some()
}
