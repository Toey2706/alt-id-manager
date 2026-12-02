// Alt ID Manager: its own updater. It reads `latest.json` from the app's own
// GitHub releases (`plugins.updater.endpoints` in tauri.altid.conf.json),
// never MultiAlt's, and installs only a build signed with the app's own key
// (`plugins.updater.pubkey`). The person always chooses when to install.
// `include!`-d by lib.rs.

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ForkUpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
    date: Option<String>,
}

/// Settings › App "Check for updates", and the quiet check at start.
#[tauri::command]
async fn fork_update_check(app: tauri::AppHandle) -> Result<Option<ForkUpdateInfo>, String> {
    use tauri_plugin_updater::UpdaterExt;
    if crate::data::settings::local_app_profile_name().is_none() {
        return Ok(None);
    }
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await.map_err(|e| e.to_string())? {
        Some(update) => Ok(Some(ForkUpdateInfo {
            version: update.version.clone(),
            current_version: update.current_version.clone(),
            notes: update.body.clone(),
            date: update.date.map(|d| d.to_string()),
        })),
        None => Ok(None),
    }
}

/// "Update now": downloads the signed installer and runs it. The installer
/// closes the app and opens the new version.
#[tauri::command]
async fn fork_update_install(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    if crate::data::settings::local_app_profile_name().is_none() {
        return Err("Not available in this build.".to_string());
    }
    let updater = app.updater().map_err(|e| e.to_string())?;
    let update = updater
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "You have the latest version".to_string())?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
}
