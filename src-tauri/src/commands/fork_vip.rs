// Alt ID Manager: checking the saved VIP server links (the upstream check is
// PRO and not in the public source). Share links (`/share?code=...&type=Server`)
// are asked to Roblox's share-link resolver, read-only, with the chosen
// account's cookie (no session refresh). A classic `privateServerLinkCode`
// link cannot be checked without joining the server, so it is reported as
// `unsupported` and the screen shows no badge for it. `include!`-d by lib.rs.

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ForkVipLinkCheck {
    link: String,
    /// `valid`, `broken`, `inactive`, `unknown` or `unsupported`.
    status: &'static str,
    reason: Option<String>,
    roblox_status: Option<String>,
    place_id: Option<i64>,
    private_server_id: Option<i64>,
    checked_at: i64,
}

/// The share-link code of a saved link, when it is a share link.
fn fork_share_code(link: &str) -> Option<String> {
    let link = link.trim();
    if looks_like_share_link_code(link) {
        return Some(link.to_string());
    }
    if looks_like_share_link(link) {
        return extract_query_param_value_recursive(link, "code");
    }
    None
}

/// Roblox's answer about one share link → the status the screen knows. Pure.
fn fork_vip_status_from(payload: &serde_json::Value) -> (&'static str, Option<String>, Option<i64>, Option<i64>) {
    let data = match &payload["privateServerInviteData"] {
        invite @ serde_json::Value::Object(_) => invite,
        _ => &payload["serverData"],
    };
    let status = data["status"].as_str().map(str::to_string);
    let place = data["placeId"].as_i64();
    let server = data["privateServerId"].as_i64();
    let kind = match status.as_deref().map(str::to_ascii_lowercase).as_deref() {
        Some("valid") if data["linkCode"].as_str().is_some_and(|c| !c.trim().is_empty()) => "valid",
        Some("valid") => "inactive",
        Some("expired") | Some("invalid") => "broken",
        Some(_) => "inactive",
        None => "unknown",
    };
    (kind, status, place, server)
}

#[tauri::command]
async fn check_vip_links(
    state: tauri::State<'_, AccountStore>,
    user_id: i64,
    links: Vec<String>,
) -> Result<Vec<ForkVipLinkCheck>, String> {
    if crate::data::settings::local_app_profile_name().is_none() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::VipLinkCheck));
    }
    let mut out = Vec::new();
    for link in links.into_iter().take(100) {
        let now = chrono::Utc::now().timestamp_millis();
        let blank = |status: &'static str, reason: Option<String>| ForkVipLinkCheck {
            link: link.clone(),
            status,
            reason,
            roblox_status: None,
            place_id: None,
            private_server_id: None,
            checked_at: now,
        };
        let Some(code) = fork_share_code(&link) else {
            out.push(blank("unsupported", None));
            continue;
        };
        let answer = read_without_refresh(state.inner(), user_id, |cookie| async move {
            api::roblox::resolve_share_link_payload(&cookie, &code, "Server").await
        })
        .await;
        match answer {
            Ok(payload) => {
                let (status, roblox_status, place_id, private_server_id) = fork_vip_status_from(&payload);
                out.push(ForkVipLinkCheck {
                    link: link.clone(),
                    status,
                    reason: None,
                    roblox_status,
                    place_id,
                    private_server_id,
                    checked_at: now,
                });
            }
            Err(e) => out.push(blank("unknown", Some(e))),
        }
        // Gentle on Roblox: one link at a time.
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    }
    Ok(out)
}

#[cfg(test)]
mod fork_vip_tests {
    use super::*;

    #[test]
    fn share_links_are_recognised_and_classic_links_are_not() {
        assert_eq!(
            fork_share_code("https://www.roblox.com/share?code=0123456789abcdef0123456789abcdef&type=Server").as_deref(),
            Some("0123456789abcdef0123456789abcdef")
        );
        assert!(fork_share_code("https://www.roblox.com/games/1/x?privateServerLinkCode=123").is_none());
    }

    #[test]
    fn roblox_answers_map_to_screen_statuses() {
        let ok = serde_json::json!({ "privateServerInviteData": { "status": "Valid", "linkCode": "abc", "placeId": 5 } });
        assert_eq!(fork_vip_status_from(&ok).0, "valid");
        assert_eq!(fork_vip_status_from(&ok).2, Some(5));
        let expired = serde_json::json!({ "privateServerInviteData": { "status": "Expired" } });
        assert_eq!(fork_vip_status_from(&expired).0, "broken");
        let off = serde_json::json!({ "privateServerInviteData": { "status": "Valid", "linkCode": "" } });
        assert_eq!(fork_vip_status_from(&off).0, "inactive");
        assert_eq!(fork_vip_status_from(&serde_json::json!({})).0, "unknown");
    }
}

// ── Groups (search only) ────────────────────────────────────────────────────

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ForkGroupResult {
    id: i64,
    name: String,
    description: String,
    member_count: i64,
    public_entry_allowed: bool,
}

/// The rows of Roblox's group search answer. Pure, so it is tested.
fn fork_group_rows(body: &serde_json::Value) -> Vec<ForkGroupResult> {
    body.get("data")
        .and_then(|d| d.as_array())
        .map(|rows| {
            rows.iter()
                .filter_map(|g| {
                    Some(ForkGroupResult {
                        id: g.get("id")?.as_i64()?,
                        name: g.get("name")?.as_str()?.to_string(),
                        description: g.get("description").and_then(|d| d.as_str()).unwrap_or("").chars().take(300).collect(),
                        member_count: g.get("memberCount").and_then(|m| m.as_i64()).unwrap_or(0),
                        public_entry_allowed: g.get("publicEntryAllowed").and_then(|p| p.as_bool()).unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Groups page: Roblox's public group search (no account needed). Joining is
/// done by the person in each account's browser (`open_account_browser` with
/// the group): the app never joins groups by itself.
#[tauri::command]
async fn fork_groups_search(keyword: String) -> Result<Vec<ForkGroupResult>, String> {
    if crate::data::settings::local_app_profile_name().is_none() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::Groups));
    }
    let keyword = keyword.trim();
    if keyword.chars().count() < 2 {
        return Ok(Vec::new());
    }
    let url = format!(
        "https://groups.roblox.com/v1/groups/search?keyword={}&prioritizeExactMatch=true&limit=25",
        urlencoding::encode(keyword)
    );
    let response = api::http_client::client().get(url).send().await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Roblox group search answered {}", response.status().as_u16()));
    }
    let body: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
    Ok(fork_group_rows(&body))
}

#[cfg(test)]
mod fork_groups_tests {
    use super::*;

    #[test]
    fn group_rows_keep_what_the_page_shows() {
        let body = serde_json::json!({ "data": [
            { "id": 7, "name": "Builders", "description": "x", "memberCount": 12, "publicEntryAllowed": true },
            { "name": "no id" }
        ]});
        let rows = fork_group_rows(&body);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, 7);
        assert!(rows[0].public_entry_allowed);
        assert!(fork_group_rows(&serde_json::json!({})).is_empty());
    }
}
