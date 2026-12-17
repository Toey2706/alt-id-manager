// Opt-in press-and-hold assistance for tracked Roblox Player windows only.
// Captures stay in memory. Unknown prompts are left for the user.

#[cfg(target_os = "windows")]
struct SecurityPromptWatch {
    stop: Arc<AtomicBool>,
    visible: Arc<AtomicBool>,
}

#[cfg(target_os = "windows")]
impl Drop for SecurityPromptWatch {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// PrintWindow can block if the client hangs after the initial health check.
/// Keep captures off the input thread so they cannot delay mouse release.
#[cfg(target_os = "windows")]
fn watch_security_prompt(
    user_id: i64,
    pid: u32,
    hwnd: isize,
    w: u32,
    h: u32,
    b: security_prompt::SecurityButton,
) -> Result<SecurityPromptWatch, String> {
    let stop = Arc::new(AtomicBool::new(false));
    let visible = Arc::new(AtomicBool::new(true));
    let (thread_stop, thread_visible) = (stop.clone(), visible.clone());
    std::thread::Builder::new()
        .name("security-prompt-watch".into())
        .spawn(move || {
            use platform::windows;
            let hwnd = hwnd as windows_sys::Win32::Foundation::HWND;
            while !thread_stop.load(Ordering::Relaxed) {
                let valid = windows::tracker().get_pid(user_id) == Some(pid)
                    && windows::get_roblox_pids().contains(&pid)
                    && windows::find_main_window(pid) == Some(hwnd)
                    && windows::get_foreground_hwnd() == hwnd;
                let present = valid
                    && windows::capture_client_bgra(hwnd).is_ok_and(|(cw, ch, pixels)| {
                        cw == w
                            && ch == h
                            && security_prompt::instruction_visible(
                                cw as usize,
                                ch as usize,
                                &pixels,
                                b,
                            )
                    });
                thread_visible.store(present, Ordering::Relaxed);
                if !present {
                    break;
                }
                std::thread::sleep(Duration::from_millis(250));
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(SecurityPromptWatch { stop, visible })
}

#[cfg(target_os = "windows")]
fn start_security_hold_loop(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut attempted = HashSet::new();
        loop {
            let handle = app.clone();
            attempted = tokio::task::spawn_blocking(move || {
                security_hold_tick(&handle, &mut attempted);
                attempted
            })
            .await
            .unwrap_or_default();
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    });
}

#[cfg(target_os = "windows")]
fn security_hold_tick(app: &tauri::AppHandle, attempted: &mut HashSet<u32>) {
    use platform::windows;
    let settings = app.state::<SettingsStore>();
    if !settings.get_bool("General", "AutoSecurityHold") {
        attempted.clear();
        return;
    }
    // Share the AFK/recording input lock: never move the mouse concurrently.
    let Ok(_input) = AFK_CYCLE_SEQ.try_lock() else {
        return;
    };
    let alive: HashSet<_> = windows::get_roblox_pids().into_iter().collect();
    let tracked = windows::tracker().get_all();
    attempted.retain(|pid| alive.contains(pid) && tracked.iter().any(|c| c.pid == *pid));
    for client in tracked {
        if !settings.get_bool("General", "AutoSecurityHold") {
            break;
        }
        if !alive.contains(&client.pid) {
            continue;
        }
        let Some(hwnd) = windows::find_main_window(client.pid) else {
            continue;
        };
        let Ok((w, h, pixels)) = windows::capture_client_bgra(hwnd) else {
            continue;
        };
        let Some(_) = security_prompt::find_security_button(w as usize, h as usize, &pixels) else {
            // A failed hold is not repeated until the prompt disappears.
            attempted.remove(&client.pid);
            continue;
        };
        if attempted.contains(&client.pid) {
            continue;
        }
        let previous = windows::get_foreground_hwnd();
        if previous != hwnd && !windows::bring_forward_for_cycle(hwnd) {
            continue;
        }
        std::thread::sleep(Duration::from_millis(150));
        let result = (|| -> Result<(), String> {
            if windows::get_foreground_hwnd() != hwnd {
                return Err("Focus changed".into());
            }
            // Capturing again after focus avoids acting on an old image or a
            // resized/moved dialog. Also revalidate tracked PID ownership.
            if windows::tracker().get_pid(client.user_id) != Some(client.pid)
                || !windows::get_roblox_pids().contains(&client.pid)
                || windows::find_main_window(client.pid) != Some(hwnd)
            {
                return Err("The Roblox window changed".into());
            }
            let (w, h, pixels) = windows::capture_client_bgra(hwnd)?;
            let b = security_prompt::find_security_button(w as usize, h as usize, &pixels)
                .ok_or("The press-and-hold prompt changed")?;
            let point = AfkPoint {
                x_pct: (b.x as f64 + b.width as f64 / 2.0) / (w - 1) as f64 * 100.0,
                y_pct: (b.y as f64 + b.height as f64 / 2.0) / (h - 1) as f64 * 100.0,
            };
            let hold_ms = settings
                .get_int("General", "SecurityHoldSeconds")
                .unwrap_or(8)
                .clamp(1, 15) as u64
                * 1000;
            attempted.insert(client.pid);
            emit_launch_log(
                app,
                client.user_id,
                "info",
                "security",
                "Press-and-hold prompt detected; holding the button...",
            );
            let watch = watch_security_prompt(client.user_id, client.pid, hwnd as isize, w, h, b)?;
            windows::hold_security_point(hwnd, point, hold_ms, || {
                settings.get_bool("General", "AutoSecurityHold")
                    && windows::tracker().get_pid(client.user_id) == Some(client.pid)
                    && watch.visible.load(Ordering::Relaxed)
            })
        })();
        if previous != hwnd
            && windows::get_foreground_hwnd() == hwnd
            && windows::window_exists(previous)
        {
            windows::give_focus_back_after_cycle(previous, &[hwnd]);
        }
        if let Err(error) = result {
            emit_launch_log(
                app,
                client.user_id,
                "warn",
                "security",
                log_msg!("Press-and-hold stopped: {{reason}}", reason = error),
            );
        } else if attempted.contains(&client.pid) {
            // Sending input is not proof that Roblox accepted verification.
            emit_launch_log(app, client.user_id, "info", "security", "Hold released. If verification remains, finish it manually or toggle the helper off and on to retry.");
        }
        // Only one window takes focus per polling pass.
        break;
    }
}
