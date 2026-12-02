// Alt ID Manager: saved avatars. Save the avatar an account wears now, then
// dress other accounts with it. Roblox only puts on items the account owns;
// the rest come back as refused ids. Nothing is bought or claimed. Saved in
// RAMAvatars.json (in DATA_FILES, so backups take it). `include!`-d by lib.rs.

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ForkSavedAvatar {
    id: String,
    name: String,
    /// The account it was saved from.
    from_user_id: i64,
    saved_at: i64,
    /// What `set_avatar` takes: playerAvatarType, scales, bodyColors, assets.
    avatar: serde_json::Value,
}

#[derive(Debug, Default, serde::Serialize, serde::Deserialize)]
struct ForkAvatarsFile {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    avatars: Vec<ForkSavedAvatar>,
}

static FORK_AVATARS_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
const FORK_MAX_AVATARS: usize = 200;

fn fork_avatars_read() -> Result<ForkAvatarsFile, String> {
    let path = crate::data::settings::get_avatars_path();
    match std::fs::read(&path) {
        Ok(bytes) if bytes.iter().all(|b| b.is_ascii_whitespace()) => Ok(ForkAvatarsFile::default()),
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| "RAMAvatars.json could not be read, so it was left as it is.".to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ForkAvatarsFile::default()),
        Err(e) => Err(format!("Failed to read saved avatars: {e}")),
    }
}

fn fork_avatars_write(file: &ForkAvatarsFile) -> Result<(), String> {
    let path = crate::data::settings::get_avatars_path();
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_vec_pretty(file).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, text).map_err(|e| format!("Failed to save avatars: {e}"))?;
    data::versions::atomic_replace(&tmp, &path).map_err(|e| format!("Failed to save avatars: {e}"))
}

/// The wearable description of an avatar as Roblox reports it
/// (`avatar/v1/users/{id}/avatar`). Pure, so it is tested.
fn fork_wearable_avatar(raw: &serde_json::Value) -> serde_json::Value {
    let mut out = serde_json::Map::new();
    if let Some(kind) = raw.get("playerAvatarType") {
        out.insert("playerAvatarType".into(), kind.clone());
    }
    if let Some(scales) = raw.get("scales") {
        out.insert("scales".into(), scales.clone());
    }
    if let Some(colors) = raw.get("bodyColors") {
        out.insert("bodyColors".into(), colors.clone());
    }
    let assets: Vec<serde_json::Value> = raw
        .get("assets")
        .and_then(|a| a.as_array())
        .map(|list| {
            list.iter()
                .filter_map(|a| {
                    let id = a.get("id")?.as_i64()?;
                    let mut item = serde_json::json!({ "id": id });
                    if let Some(meta) = a.get("meta") {
                        item["meta"] = meta.clone();
                    }
                    Some(item)
                })
                .collect()
        })
        .unwrap_or_default();
    out.insert("assets".into(), serde_json::Value::Array(assets));
    serde_json::Value::Object(out)
}

#[tauri::command]
fn fork_avatars_list() -> Result<Vec<ForkSavedAvatar>, String> {
    if !fork_extras_on() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::Avatars));
    }
    Ok(fork_avatars_read()?.avatars)
}

/// Saves what `user_id` wears now (a public read; no cookie needed).
#[tauri::command]
async fn fork_avatar_save_from_account(user_id: i64, name: String) -> Result<ForkSavedAvatar, String> {
    if !fork_extras_on() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::Avatars));
    }
    let response = api::http_client::client()
        .get(format!("https://avatar.roblox.com/v1/users/{user_id}/avatar"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Roblox did not return the avatar (status {})", response.status().as_u16()));
    }
    let raw: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
    let now = chrono::Utc::now().timestamp_millis();
    let name = name.trim().chars().take(60).collect::<String>();
    let saved = ForkSavedAvatar {
        id: format!("av-{now}"),
        name: if name.is_empty() { format!("Avatar {now}") } else { name },
        from_user_id: user_id,
        saved_at: now,
        avatar: fork_wearable_avatar(&raw),
    };
    let _guard = FORK_AVATARS_LOCK.lock().map_err(|e| e.to_string())?;
    let mut file = fork_avatars_read()?;
    if file.avatars.len() >= FORK_MAX_AVATARS {
        return Err(format!("Up to {FORK_MAX_AVATARS} saved avatars."));
    }
    file.version = 1;
    file.avatars.push(saved.clone());
    fork_avatars_write(&file)?;
    Ok(saved)
}

#[tauri::command]
fn fork_avatar_delete(id: String) -> Result<bool, String> {
    let _guard = FORK_AVATARS_LOCK.lock().map_err(|e| e.to_string())?;
    let mut file = fork_avatars_read()?;
    let before = file.avatars.len();
    file.avatars.retain(|a| a.id != id);
    if file.avatars.len() == before {
        return Ok(false);
    }
    fork_avatars_write(&file)?;
    Ok(true)
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ForkWearResult {
    user_id: i64,
    ok: bool,
    /// Items Roblox would not put on (not owned by this account).
    refused: Vec<i64>,
    error: Option<String>,
}

/// Dresses each account with the saved avatar, one at a time.
#[tauri::command]
async fn fork_avatar_wear(
    state: tauri::State<'_, AccountStore>,
    id: String,
    user_ids: Vec<i64>,
) -> Result<Vec<ForkWearResult>, String> {
    if !fork_extras_on() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::Avatars));
    }
    let avatar = fork_avatars_read()?
        .avatars
        .into_iter()
        .find(|a| a.id == id)
        .ok_or_else(|| "This avatar no longer exists.".to_string())?
        .avatar;
    let mut out = Vec::new();
    for (i, user_id) in user_ids.into_iter().take(200).enumerate() {
        if i > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
        }
        let avatar = avatar.clone();
        let result = run_with_session_retry(state.inner(), user_id, |cookie| {
            let avatar = avatar.clone();
            async move { api::roblox::set_avatar(&cookie, avatar).await }
        })
        .await;
        out.push(match result {
            Ok(refused) => ForkWearResult { user_id, ok: true, refused, error: None },
            Err(e) => ForkWearResult { user_id, ok: false, refused: Vec::new(), error: Some(e) },
        });
    }
    Ok(out)
}

#[cfg(test)]
mod fork_avatars_tests {
    use super::*;

    #[test]
    fn the_wearable_avatar_keeps_only_what_set_avatar_takes() {
        let raw = serde_json::json!({
            "playerAvatarType": "R15",
            "scales": { "height": 1.0 },
            "bodyColors": { "headColorId": 1 },
            "assets": [
                { "id": 10, "name": "Hat", "assetType": { "id": 8 } },
                { "id": 11, "meta": { "order": 1 } },
                { "name": "no id" }
            ],
            "emotes": [1, 2]
        });
        let w = fork_wearable_avatar(&raw);
        assert_eq!(w["playerAvatarType"], "R15");
        assert_eq!(w["assets"].as_array().unwrap().len(), 2);
        assert_eq!(w["assets"][0], serde_json::json!({ "id": 10 }));
        assert_eq!(w["assets"][1]["meta"]["order"], 1);
        assert!(w.get("emotes").is_none());
    }
}
