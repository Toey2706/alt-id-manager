// Alt ID Manager: running launch presets (open, schedule, close). The upstream
// run code (launch_preset_runs.rs) is PRO and not in the public source; the
// preset store, the account rules (`resolve_preset_accounts`) and the schedule
// math (`due_actions`, `next_open_after`, `next_close_after`) are, and this
// file drives them. `include!`-d by lib.rs.

/// The accounts each preset opened last, to count its open windows and to
/// close them on schedule.
static FORK_PRESET_RUNS: std::sync::LazyLock<std::sync::Mutex<HashMap<String, Vec<i64>>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(HashMap::new()));

fn fork_presets_on() -> bool {
    crate::data::settings::local_app_profile_name().is_some()
}

/// The preset's accounts right now (a group preset follows the group).
fn fork_preset_accounts(app: &tauri::AppHandle, preset: &data::launch_presets::LaunchPreset) -> Result<Vec<i64>, String> {
    let accounts = app.state::<AccountStore>().get_all()?;
    let pairs: Vec<(i64, &str)> = accounts.iter().map(|a| (a.user_id, a.group.as_str())).collect();
    data::launch_presets::resolve_preset_accounts(preset, &pairs)
}

fn fork_local_ms(at: chrono::NaiveDateTime) -> Option<i64> {
    use chrono::TimeZone;
    chrono::Local.from_local_datetime(&at).earliest().map(|t| t.timestamp_millis())
}

/// Next open/close and the windows the last run left open.
fn fork_preset_run_infos(presets: &[data::launch_presets::LaunchPreset]) -> Vec<PresetRunInfo> {
    let now = chrono::Local::now().naive_local();
    let runs = FORK_PRESET_RUNS.lock().map(|r| r.clone()).unwrap_or_default();
    #[cfg(target_os = "windows")]
    let tracker = platform::windows::tracker();
    presets
        .iter()
        .map(|preset| {
            let schedule = preset.schedule.as_ref();
            #[cfg(target_os = "windows")]
            let open_user_ids: Vec<i64> = runs
                .get(&preset.id)
                .map(|ids| ids.iter().copied().filter(|uid| tracker.get_pid(*uid).is_some()).collect())
                .unwrap_or_default();
            #[cfg(not(target_os = "windows"))]
            let open_user_ids: Vec<i64> = {
                let _ = &runs;
                Vec::new()
            };
            PresetRunInfo {
                next_open_at: schedule
                    .and_then(|s| data::launch_presets::next_open_after(s, now))
                    .and_then(fork_local_ms),
                next_close_at: schedule
                    .and_then(|s| data::launch_presets::next_close_after(s, now))
                    .and_then(fork_local_ms),
                open_user_ids,
            }
        })
        .collect()
}

fn fork_forget_preset_run(preset_id: &str) {
    if let Ok(mut runs) = FORK_PRESET_RUNS.lock() {
        runs.remove(preset_id);
    }
}

/// Presets › Launch, the tray and the schedule (through the screen's normal
/// launch flow, `tray-launch-preset`). Returns how many accounts it queued.
#[cfg(target_os = "windows")]
#[tauri::command]
async fn launch_preset(app: tauri::AppHandle, id: String) -> Result<usize, String> {
    if !fork_presets_on() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::LaunchPresets));
    }
    let preset = app
        .state::<LaunchPresetStore>()
        .get(&id)?
        .ok_or_else(|| "This preset no longer exists.".to_string())?;
    let user_ids = fork_preset_accounts(&app, &preset)?;
    if user_ids.is_empty() {
        return Err("This preset has no accounts to launch".to_string());
    }
    if let Ok(mut runs) = FORK_PRESET_RUNS.lock() {
        runs.insert(preset.id.clone(), user_ids.clone());
    }
    let count = user_ids.len();
    launch_multiple(
        app.clone(),
        app.state::<AccountStore>(),
        app.state::<SettingsStore>(),
        app.state::<data::versions::VersionsCatalogStore>(),
        user_ids,
        preset.place_id,
        preset.job_id.clone(),
        String::new(),
        None,
        None,
    )
    .await?;
    Ok(count)
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
async fn launch_preset(_id: String) -> Result<usize, String> {
    Err("Launch presets run on Windows only.".to_string())
}

/// Presets › "Close them": close the windows the preset's last run opened.
#[tauri::command(async)]
fn close_preset_windows(id: String) -> Result<usize, String> {
    let ids = FORK_PRESET_RUNS.lock().ok().and_then(|r| r.get(&id).cloned()).unwrap_or_default();
    #[cfg(target_os = "windows")]
    {
        let tracker = platform::windows::tracker();
        let mut closed = 0;
        for uid in ids {
            if tracker.get_pid(uid).is_some() && tracker.kill_for_user(uid) {
                closed += 1;
            }
        }
        fork_forget_preset_run(&id);
        Ok(closed)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = ids;
        Ok(0)
    }
}

/// The scheduler: every 15 s, opens and closes what is due since the last
/// look. Nothing is caught up after the app was closed or the PC slept.
#[cfg(target_os = "windows")]
fn fork_start_preset_scheduler(app: tauri::AppHandle) {
    if !fork_presets_on() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let mut last = chrono::Local::now().naive_local();
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(15)).await;
            let now = chrono::Local::now().naive_local();
            // A long gap (sleep, clock change): skip it instead of firing everything.
            if now <= last || now - last > chrono::Duration::minutes(2) {
                last = now;
                continue;
            }
            let presets = app.state::<LaunchPresetStore>().list().unwrap_or_default();
            for preset in presets {
                let Some(schedule) = preset.schedule.as_ref() else { continue };
                for action in data::launch_presets::due_actions(schedule, last, now) {
                    match action {
                        data::launch_presets::PresetAction::Open => {
                            // The screen runs the normal launch (online-account check included).
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                            }
                            let _ = app.emit("tray-launch-preset", serde_json::json!({ "presetId": preset.id }));
                        }
                        data::launch_presets::PresetAction::Close => {
                            let id = preset.id.clone();
                            let _ = tokio::task::spawn_blocking(move || close_preset_windows(id)).await;
                        }
                    }
                }
            }
            last = now;
        }
    });
}
