// Alt ID Manager: memory limit, CPU control and Discord alerts.
//
// The published source only ships no-op hooks for these three (the stubs in
// memory_ceiling_free_stub.rs, cpu_control_free_stub.rs and
// webhook_free_stub.rs). In the Alt ID Manager fork (own product name, see
// `local_app_profile_name`) those hooks call into this file. Everything here
// only touches clients this app opened (never one opened from the website).
// `include!`-d by lib.rs, so it shares the crate root scope.

/// The fork's own features are on (Alt ID Manager product name).
fn fork_extras_on() -> bool {
    crate::data::settings::local_app_profile_name().is_some()
}

// ── memory limit ────────────────────────────────────────────────────────────

/// Field on the account with its own limit; `Optimization.MemoryLimit` is the
/// default for every account. Same format as src/utils/memoryLimit.ts.
const FORK_MEMORY_FIELD: &str = "MemoryLimit";
/// After a trim, ask again at most every 5 minutes.
const FORK_TRIM_EVERY_MS: i64 = 5 * 60_000;
/// Still over a minute after a trim: close (only with the option on).
const FORK_CLOSE_AFTER_MS: i64 = 60_000;
/// A new client gets this long to load before it is judged.
const FORK_CLIENT_GRACE_MS: i64 = 35_000;

/// `parse_memory_limit`: MB (0 = no limit), or `None` when empty/unreadable.
pub(crate) fn fork_parse_memory_limit(raw: Option<&str>) -> Option<u64> {
    let value = raw.unwrap_or("").trim();
    if value.is_empty() {
        return None;
    }
    if value.eq_ignore_ascii_case("off") {
        return Some(0);
    }
    let mb: u64 = value.parse().ok()?;
    if mb == 0 {
        return Some(0);
    }
    Some(mb.clamp(256, 65_536))
}

#[derive(Debug, Clone, Default)]
struct ForkMemoryEntry {
    pid: u32,
    first_seen_ms: i64,
    memory_mb: Option<u64>,
    limit_mb: Option<u64>,
    over: bool,
    trimmed_at_ms: Option<i64>,
    /// Memory growth restart: when the client was first seen in a game, and its
    /// memory two minutes later (the baseline).
    in_game_since_ms: Option<i64>,
    baseline_mb: Option<u64>,
}

/// `Optimization.RestartOnMemoryGrowth`: a client whose memory grew this many
/// times over its baseline is restarted.
const FORK_GROWTH_FACTOR: u64 = 3;
/// Below this the client is left alone, however much it grew.
const FORK_GROWTH_MIN_MB: u64 = 1_500;
/// The baseline is read this long after the client joins a game.
const FORK_GROWTH_BASELINE_AFTER_MS: i64 = 120_000;
/// One restart at a time: at least this long between two.
const FORK_GROWTH_COOLDOWN_MS: i64 = 120_000;
static FORK_LAST_GROWTH_RESTART_MS: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

/// The client grew enough to be restarted. Pure, so it is tested.
pub(crate) fn fork_growth_restart_due(baseline_mb: Option<u64>, memory_mb: Option<u64>) -> bool {
    match (baseline_mb, memory_mb) {
        (Some(base), Some(now)) if base > 0 => now >= FORK_GROWTH_MIN_MB && now >= base.saturating_mul(FORK_GROWTH_FACTOR),
        _ => false,
    }
}

static FORK_MEMORY: std::sync::LazyLock<std::sync::Mutex<HashMap<i64, ForkMemoryEntry>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(HashMap::new()));

/// What one pass decided for one client.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ForkMemoryAction {
    Nothing,
    Trim,
    Close,
}

/// The decision for one reading. Pure, so the tests cover it.
pub(crate) fn fork_memory_action(
    memory_mb: Option<u64>,
    limit_mb: u64,
    close_over: bool,
    age_ms: i64,
    trimmed_at_ms: Option<i64>,
    now_ms: i64,
) -> ForkMemoryAction {
    let Some(mb) = memory_mb else {
        return ForkMemoryAction::Nothing;
    };
    if limit_mb == 0 || mb <= limit_mb || age_ms < FORK_CLIENT_GRACE_MS {
        return ForkMemoryAction::Nothing;
    }
    match trimmed_at_ms {
        Some(at) if close_over && now_ms - at >= FORK_CLOSE_AFTER_MS => ForkMemoryAction::Close,
        Some(at) if now_ms - at < FORK_TRIM_EVERY_MS => ForkMemoryAction::Nothing,
        _ => ForkMemoryAction::Trim,
    }
}

fn fork_client_memory_of(user_id: i64) -> Option<ClientMemoryView> {
    if !fork_extras_on() {
        return None;
    }
    let map = FORK_MEMORY.lock().ok()?;
    let e = map.get(&user_id)?;
    Some(ClientMemoryView {
        memory_mb: e.memory_mb,
        limit_mb: e.limit_mb.filter(|mb| *mb > 0),
        over: e.over,
        trimmed_at_ms: e.trimmed_at_ms,
    })
}

fn fork_client_memory_was_trimmed(user_id: i64) -> bool {
    fork_extras_on()
        && FORK_MEMORY
            .lock()
            .map(|m| m.get(&user_id).is_some_and(|e| e.trimmed_at_ms.is_some()))
            .unwrap_or(false)
}

/// The account fields one pass needs (`user_id -> fields`).
fn fork_account_fields(app: &tauri::AppHandle) -> HashMap<i64, HashMap<String, String>> {
    app.state::<AccountStore>()
        .get_all()
        .map(|list| {
            list.into_iter()
                .map(|a| (a.user_id, a.fields.into_iter().collect::<HashMap<String, String>>()))
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(target_os = "windows")]
async fn fork_memory_ceiling_tick(app: &tauri::AppHandle) {
    if !fork_extras_on() {
        return;
    }
    let settings = app.state::<SettingsStore>();
    let default_mb = fork_parse_memory_limit(Some(&settings.get_string("Optimization", "MemoryLimit"))).unwrap_or(0);
    let close_over = settings.get_bool("Optimization", "CloseOverMemoryLimit");
    let fields = fork_account_fields(app);
    let clients: Vec<(i64, u32)> = platform::windows::tracker()
        .get_all()
        .into_iter()
        .filter(|p| !p.adopted)
        .map(|p| (p.user_id, p.pid))
        .collect();
    let now_ms = chrono::Utc::now().timestamp_millis();
    let readings: Vec<(i64, u32, Option<u64>)> = tokio::task::spawn_blocking(move || {
        clients
            .into_iter()
            .map(|(uid, pid)| (uid, pid, platform::windows::get_process_memory_mb(pid)))
            .collect()
    })
    .await
    .unwrap_or_default();

    let mut to_trim = Vec::new();
    let mut to_close = Vec::new();
    // Memory growth restart: only accounts that auto-reconnect (they come back
    // to the same server), one client at a time.
    let growth_on = settings.get_bool("Optimization", "RestartOnMemoryGrowth");
    let reconnect_default = settings.get_bool("General", "AutoReconnect");
    let in_game: HashMap<i64, (u32, bool)> = CLIENT_HEALTH_VIEWS
        .lock()
        .map(|views| views.iter().map(|(uid, v)| (*uid, (v.pid, v.in_game))).collect())
        .unwrap_or_default();
    let mut growth_restart: Option<(i64, u32, u64, u64)> = None;
    let growth_ready =
        now_ms - FORK_LAST_GROWTH_RESTART_MS.load(std::sync::atomic::Ordering::SeqCst) >= FORK_GROWTH_COOLDOWN_MS;
    {
        let Ok(mut map) = FORK_MEMORY.lock() else { return };
        map.retain(|uid, e| readings.iter().any(|(u, p, _)| u == uid && *p == e.pid));
        for (uid, pid, memory_mb) in &readings {
            let own = fork_parse_memory_limit(fields.get(uid).and_then(|f| f.get(FORK_MEMORY_FIELD)).map(String::as_str));
            let limit_mb = own.unwrap_or(default_mb);
            let entry = map.entry(*uid).or_insert_with(|| ForkMemoryEntry {
                pid: *pid,
                first_seen_ms: now_ms,
                ..ForkMemoryEntry::default()
            });
            entry.memory_mb = *memory_mb;
            entry.limit_mb = Some(limit_mb);
            entry.over = limit_mb > 0 && memory_mb.is_some_and(|mb| mb > limit_mb);
            match fork_memory_action(*memory_mb, limit_mb, close_over, now_ms - entry.first_seen_ms, entry.trimmed_at_ms, now_ms) {
                ForkMemoryAction::Nothing => {}
                ForkMemoryAction::Trim => {
                    entry.trimmed_at_ms = Some(now_ms);
                    to_trim.push(*pid);
                }
                ForkMemoryAction::Close => to_close.push((*uid, *pid, memory_mb.unwrap_or(0), limit_mb)),
            }
            let playing = in_game.get(uid).is_some_and(|(view_pid, playing)| view_pid == pid && *playing);
            if !playing {
                entry.in_game_since_ms = None;
                entry.baseline_mb = None;
                continue;
            }
            let since = *entry.in_game_since_ms.get_or_insert(now_ms);
            if entry.baseline_mb.is_none() && now_ms - since >= FORK_GROWTH_BASELINE_AFTER_MS {
                entry.baseline_mb = *memory_mb;
            }
            let reconnects = reconnect_enabled(
                fields.get(uid).and_then(|f| f.get("AutoReconnect")).map(String::as_str),
                reconnect_default,
                false,
            );
            if growth_on
                && growth_ready
                && growth_restart.is_none()
                && reconnects
                && !to_close.iter().any(|(u, _, _, _)| u == uid)
                && fork_growth_restart_due(entry.baseline_mb, *memory_mb)
            {
                let base = entry.baseline_mb.unwrap_or(0);
                growth_restart = Some((*uid, *pid, memory_mb.unwrap_or(0), base.saturating_mul(FORK_GROWTH_FACTOR)));
            }
        }
        if let Some((uid, _, _, _)) = growth_restart {
            FORK_LAST_GROWTH_RESTART_MS.store(now_ms, std::sync::atomic::Ordering::SeqCst);
            to_close.push(growth_restart.unwrap());
            let _ = uid;
        }
        for (uid, _, _, _) in &to_close {
            map.remove(uid);
        }
    }
    if !to_trim.is_empty() {
        let _ = tokio::task::spawn_blocking(move || {
            for pid in to_trim {
                platform::windows::trim_working_set(pid);
            }
        })
        .await;
    }
    for (uid, pid, memory_mb, limit_mb) in to_close {
        // The tracker's "unhealthy" close: the drop monitor sees it as a drop,
        // so auto-reconnect brings the account back when it is on.
        let closed = tokio::task::spawn_blocking(move || {
            let tracker = platform::windows::tracker();
            tracker.get_pid(uid) == Some(pid) && tracker.close_unhealthy(uid)
        })
        .await
        .unwrap_or(false);
        if closed {
            notify_webhook(
                app,
                WebhookEventKind::MemoryClosed,
                uid,
                Some(WebhookReason::MemoryOverLimit { memory_mb, limit_mb }),
                None,
            );
        }
    }
}

// ── CPU control ─────────────────────────────────────────────────────────────

/// Account fields: `CpuPriority` ("normal" | "below" | "low"; empty = the
/// default) and `CpuCap` (percent of the whole PC, 5-100; "0" = no cap).
/// Defaults for every account: `Optimization.CpuPriorityDefault` (empty = leave
/// the client as launched) and `Optimization.CpuCapDefault`.
const FORK_CPU_PRIORITY_FIELD: &str = "CpuPriority";
const FORK_CPU_CAP_FIELD: &str = "CpuCap";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) struct ForkCpuChoice {
    pub priority: Option<&'static str>,
    pub cap: Option<u32>,
}

fn fork_parse_priority(raw: Option<&str>) -> Option<Option<&'static str>> {
    match raw.map(str::trim).unwrap_or("") {
        "" => None,
        "normal" => Some(Some("normal")),
        "below" => Some(Some("below")),
        "low" => Some(Some("low")),
        // "leave": as launched.
        _ => Some(None),
    }
}

fn fork_parse_cap(raw: Option<&str>) -> Option<Option<u32>> {
    let value = raw.map(str::trim).unwrap_or("");
    if value.is_empty() {
        return None;
    }
    match value.parse::<u32>() {
        Ok(0) | Err(_) => Some(None),
        Ok(p) => Some(Some(p.clamp(5, 100))),
    }
}

/// The account's own choice wins over the default.
pub(crate) fn fork_cpu_choice(
    priority_field: Option<&str>,
    cap_field: Option<&str>,
    default_priority: &str,
    default_cap: &str,
) -> ForkCpuChoice {
    ForkCpuChoice {
        priority: fork_parse_priority(priority_field)
            .or_else(|| fork_parse_priority(Some(default_priority)))
            .flatten(),
        cap: fork_parse_cap(cap_field).or_else(|| fork_parse_cap(Some(default_cap))).flatten(),
    }
}

#[derive(Debug, Clone, Default)]
struct ForkCpuEntry {
    pid: u32,
    first_seen_ms: i64,
    applied: Option<ForkCpuChoice>,
    wanted: ForkCpuChoice,
    failed: bool,
    /// This app put a cap on the client's Job.
    capped: bool,
    /// This app changed the client's priority.
    prioritized: bool,
}

static FORK_CPU: std::sync::LazyLock<std::sync::Mutex<HashMap<i64, ForkCpuEntry>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(HashMap::new()));

fn fork_client_cpu_of(user_id: i64) -> Option<ClientCpuView> {
    if !fork_extras_on() {
        return None;
    }
    let map = FORK_CPU.lock().ok()?;
    let e = map.get(&user_id)?;
    if e.wanted == ForkCpuChoice::default() && !e.capped && !e.prioritized {
        return None;
    }
    Some(ClientCpuView {
        applied: !e.failed && e.applied == Some(e.wanted),
        pending: !e.failed && e.applied != Some(e.wanted),
        failed: e.failed,
    })
}

fn fork_cpu_control_owns_job(pid: u32) -> bool {
    fork_extras_on() && FORK_CPU.lock().map(|m| m.values().any(|e| e.pid == pid && e.capped)).unwrap_or(false)
}

#[cfg(target_os = "windows")]
fn fork_apply_cpu(pid: u32, wanted: ForkCpuChoice, entry: &ForkCpuEntry) -> Result<(), String> {
    match wanted.priority {
        Some(p) => platform::windows::set_client_priority(pid, p)?,
        // Turned off after this app changed it: back to normal.
        None if entry.prioritized => platform::windows::set_client_priority(pid, "normal")?,
        None => {}
    }
    if wanted.cap.is_some() || entry.capped {
        platform::windows::ensure_job_cpu_cap(pid, wanted.cap)?;
    }
    Ok(())
}

#[cfg(target_os = "windows")]
async fn fork_cpu_control_tick(app: &tauri::AppHandle) {
    if !fork_extras_on() {
        return;
    }
    let settings = app.state::<SettingsStore>();
    let default_priority = settings.get_string("Optimization", "CpuPriorityDefault");
    let default_cap = settings.get_string("Optimization", "CpuCapDefault");
    let fields = fork_account_fields(app);
    let clients: Vec<(i64, u32)> = platform::windows::tracker()
        .get_all()
        .into_iter()
        .filter(|p| !p.adopted)
        .map(|p| (p.user_id, p.pid))
        .collect();
    let now_ms = chrono::Utc::now().timestamp_millis();
    let Ok(mut map) = FORK_CPU.lock() else { return };
    map.retain(|uid, e| clients.iter().any(|(u, p)| u == uid && *p == e.pid));
    for (uid, pid) in clients {
        let f = fields.get(&uid);
        let wanted = fork_cpu_choice(
            f.and_then(|f| f.get(FORK_CPU_PRIORITY_FIELD)).map(String::as_str),
            f.and_then(|f| f.get(FORK_CPU_CAP_FIELD)).map(String::as_str),
            &default_priority,
            &default_cap,
        );
        let entry = map.entry(uid).or_insert_with(|| ForkCpuEntry {
            pid,
            first_seen_ms: now_ms,
            ..ForkCpuEntry::default()
        });
        if wanted != entry.wanted {
            entry.failed = false;
        }
        entry.wanted = wanted;
        if now_ms - entry.first_seen_ms < FORK_CLIENT_GRACE_MS || entry.applied == Some(wanted) || entry.failed {
            continue;
        }
        match fork_apply_cpu(pid, wanted, entry) {
            Ok(()) => {
                entry.applied = Some(wanted);
                entry.prioritized = wanted.priority.is_some();
                entry.capped = wanted.cap.is_some();
            }
            Err(err) => {
                eprintln!("[cpu-control] PID {pid}: {err}");
                entry.failed = true;
            }
        }
    }
}

/// On exit: clients keep running, so give back normal priority and lift caps.
#[cfg(target_os = "windows")]
fn fork_release_cpu_control_on_exit() {
    let Ok(map) = FORK_CPU.lock() else { return };
    for e in map.values() {
        if e.prioritized {
            let _ = platform::windows::set_client_priority(e.pid, "normal");
        }
        if e.capped {
            let _ = platform::windows::ensure_job_cpu_cap(e.pid, None);
        }
    }
}

// ── Discord alerts ──────────────────────────────────────────────────────────

/// Only Discord's own webhook addresses are accepted, so nothing can be sent
/// anywhere else by mistake.
pub(crate) fn fork_valid_webhook_url(url: &str) -> bool {
    let url = url.trim();
    ["https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/", "https://canary.discord.com/api/webhooks/", "https://ptb.discord.com/api/webhooks/"]
        .iter()
        .any(|prefix| url.starts_with(prefix) && url.len() > prefix.len() + 10)
        && !url.chars().any(|c| c.is_whitespace())
}

/// "HH:MM" → minutes after midnight.
fn fork_parse_hhmm(raw: &str) -> Option<u32> {
    let (h, m) = raw.trim().split_once(':')?;
    let (h, m): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

/// `now` falls inside the quiet hours (which may cross midnight).
pub(crate) fn fork_in_quiet_hours(start: &str, end: &str, now_minutes: u32) -> bool {
    let (Some(s), Some(e)) = (fork_parse_hhmm(start), fork_parse_hhmm(end)) else {
        return false;
    };
    if s == e {
        return false;
    }
    if s < e {
        now_minutes >= s && now_minutes < e
    } else {
        now_minutes >= s || now_minutes < e
    }
}

/// "MainAccount" → "Ma*******t" (option "MaskNames").
pub(crate) fn fork_mask_name(name: &str) -> String {
    let chars: Vec<char> = name.chars().collect();
    if chars.len() <= 3 {
        return "*".repeat(chars.len().max(1));
    }
    let mut out: String = chars[..2].iter().collect();
    out.push_str(&"*".repeat(chars.len() - 3));
    out.push(chars[chars.len() - 1]);
    out
}

/// Discord's limit for one message is 2000 characters: split by lines.
pub(crate) fn fork_split_message(lines: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    for line in lines {
        let line: String = line.chars().take(1900).collect();
        if !current.is_empty() && current.chars().count() + line.chars().count() + 1 > 1900 {
            out.push(std::mem::take(&mut current));
        }
        if !current.is_empty() {
            current.push('\n');
        }
        current.push_str(&line);
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

struct ForkWebhookQueue {
    lines: Vec<String>,
    sender_running: bool,
}

static FORK_WEBHOOK: std::sync::LazyLock<std::sync::Mutex<ForkWebhookQueue>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(ForkWebhookQueue { lines: Vec::new(), sender_running: false }));
static FORK_WEBHOOK_LAST_ERROR: std::sync::LazyLock<std::sync::Mutex<Option<String>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(None));

/// How to name the account in the message.
fn fork_webhook_name(app: &tauri::AppHandle, user_id: i64) -> String {
    let name = app
        .state::<AccountStore>()
        .get_all()
        .ok()
        .and_then(|list| list.into_iter().find(|a| a.user_id == user_id))
        .map(|a| if a.alias.trim().is_empty() { a.username } else { format!("{} ({})", a.alias.trim(), a.username) })
        .unwrap_or_else(|| user_id.to_string());
    if app.state::<SettingsStore>().get_bool("Webhook", "MaskNames") {
        fork_mask_name(&name)
    } else {
        name
    }
}

/// Puts one line in the queue when alerts are on, the event is picked and it
/// is not quiet time. The sender posts the queue every few seconds.
fn fork_webhook_push(app: &tauri::AppHandle, option: &str, user_id: Option<i64>, text: String) {
    if !fork_extras_on() {
        return;
    }
    let settings = app.state::<SettingsStore>();
    if !settings.get_bool("Webhook", "Enabled") || !settings.get_bool("Webhook", option) {
        return;
    }
    if !fork_valid_webhook_url(&settings.get_string("Webhook", "Url")) {
        return;
    }
    let now = chrono::Local::now();
    use chrono::Timelike;
    let minutes = now.hour() * 60 + now.minute();
    if settings.get_bool("Webhook", "QuietHours")
        && fork_in_quiet_hours(&settings.get_string("Webhook", "QuietStart"), &settings.get_string("Webhook", "QuietEnd"), minutes)
    {
        return;
    }
    let who = user_id.map(|uid| format!("**{}** ", fork_webhook_name(app, uid))).unwrap_or_default();
    let line = format!("`{}` {}{}", now.format("%H:%M"), who, text);
    let start_sender = {
        let Ok(mut q) = FORK_WEBHOOK.lock() else { return };
        if q.lines.len() < 200 {
            q.lines.push(line);
        }
        let start = !q.sender_running;
        q.sender_running = true;
        start
    };
    if start_sender {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { fork_webhook_sender(app).await });
    }
}

/// Posts what is queued, a few seconds at a time, until the queue is empty.
async fn fork_webhook_sender(app: tauri::AppHandle) {
    loop {
        tokio::time::sleep(std::time::Duration::from_secs(3)).await;
        let lines = {
            let Ok(mut q) = FORK_WEBHOOK.lock() else { return };
            if q.lines.is_empty() {
                q.sender_running = false;
                return;
            }
            std::mem::take(&mut q.lines)
        };
        let url = app.state::<SettingsStore>().get_string("Webhook", "Url");
        for message in fork_split_message(&lines) {
            let result = fork_post_webhook(&url, &message).await;
            if let Ok(mut last) = FORK_WEBHOOK_LAST_ERROR.lock() {
                *last = result.err();
            }
        }
    }
}

async fn fork_post_webhook(url: &str, content: &str) -> Result<(), String> {
    if !fork_valid_webhook_url(url) {
        return Err("This is not a Discord webhook address.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let body = serde_json::json!({
        "username": "Alt ID Manager",
        "content": content,
        "allowed_mentions": { "parse": [] },
    });
    for _ in 0..3 {
        let response = client.post(url.trim()).json(&body).send().await.map_err(|e| e.to_string())?;
        let status = response.status();
        if status.is_success() {
            return Ok(());
        }
        if status.as_u16() == 429 {
            let wait = response
                .json::<serde_json::Value>()
                .await
                .ok()
                .and_then(|v| v.get("retry_after").and_then(|r| r.as_f64()))
                .unwrap_or(2.0)
                .clamp(0.5, 30.0);
            tokio::time::sleep(std::time::Duration::from_secs_f64(wait)).await;
            continue;
        }
        return Err(format!("Discord answered {}", status.as_u16()));
    }
    Err("Discord kept asking to slow down".to_string())
}

fn fork_drop_text(drop: &ClientDrop) -> String {
    let kind = match drop.kind {
        DropKind::Disconnected => "disconnected",
        DropKind::Kicked => "was kicked",
        DropKind::ServerShutdown => "server shut down",
        DropKind::Crashed => "Roblox closed or crashed",
    };
    let mut text = format!("🔴 {kind}");
    if let Some(code) = drop.code {
        text.push_str(&format!(" (code {code})"));
    }
    if let Some(message) = drop.message.as_deref().filter(|m| !m.trim().is_empty()) {
        let short: String = message.trim().chars().take(200).collect();
        text.push_str(&format!(": {short}"));
    }
    text
}

fn fork_webhook_notify(
    app: &tauri::AppHandle,
    kind: WebhookEventKind,
    user_id: i64,
    reason: Option<WebhookReason>,
    place_id: Option<i64>,
) {
    let place = place_id.map(|p| format!(" (place {p})")).unwrap_or_default();
    let (option, who, text) = match kind {
        WebhookEventKind::LaunchFailed => {
            let why = match reason {
                Some(WebhookReason::AuthTicketFailed) => ": could not get a sign-in ticket (session may have expired)",
                Some(WebhookReason::ClientDidNotOpen) => ": Roblox did not open",
                Some(WebhookReason::Banned) => ": the account is banned",
                _ => "",
            };
            ("NotifyLaunchFailed", Some(user_id), format!("⚠️ launch failed{why}{place}"))
        }
        WebhookEventKind::Moderated => ("NotifyModerated", Some(user_id), format!("⛔ was moderated by Roblox{place}")),
        WebhookEventKind::MemoryClosed => {
            let detail = match reason {
                Some(WebhookReason::MemoryOverLimit { memory_mb, limit_mb }) => {
                    format!(": {memory_mb} MB, over the {limit_mb} MB limit")
                }
                Some(WebhookReason::MemoryBelowMinimum { memory_mb, min_mb }) => {
                    format!(": {memory_mb} MB, below the {min_mb} MB minimum")
                }
                _ => String::new(),
            };
            ("NotifyMemoryClosed", Some(user_id), format!("🧹 client closed by the memory rule{detail}"))
        }
        WebhookEventKind::BatchFinished => {
            let detail = match reason {
                Some(WebhookReason::BatchResult { done, failed, cancelled }) => {
                    format!(": {done} opened, {failed} failed, {cancelled} cancelled")
                }
                _ => String::new(),
            };
            ("NotifyBatchFinished", None, format!("✅ launch batch finished{detail}"))
        }
    };
    fork_webhook_push(app, option, who, text);
}

#[cfg(target_os = "windows")]
fn fork_webhook_after_health_tick(app: &tauri::AppHandle, notices: &[HealthNotice]) {
    if !fork_extras_on() || notices.is_empty() {
        return;
    }
    for notice in notices {
        match notice {
            HealthNotice::Dropped { user_id, drop, .. } => {
                fork_webhook_push(app, "NotifyDropped", Some(*user_id), fork_drop_text(drop));
            }
            HealthNotice::NotResponding { user_id, not_responding: true } => {
                fork_webhook_push(app, "NotifyNotResponding", Some(*user_id), "🟠 Roblox is not responding".to_string());
            }
            HealthNotice::WrongAccount { user_id, logged_user_id } => fork_webhook_push(
                app,
                "NotifyWrongAccount",
                Some(*user_id),
                format!("⚠️ the client signed in as another account ({logged_user_id})"),
            ),
            _ => {}
        }
    }
}

/// Reconnect results (from the fork's reconnect loop).
fn fork_webhook_reconnect_notices(app: &tauri::AppHandle, notices: &[ReconnectNotice]) {
    for notice in notices {
        match notice {
            ReconnectNotice::Reconnected { user_id } | ReconnectNotice::BackByItself { user_id } => {
                fork_webhook_push(app, "NotifyReconnected", Some(*user_id), "🟢 back in game".to_string());
            }
            ReconnectNotice::GaveUp { user_id, attempts } => fork_webhook_push(
                app,
                "NotifyReconnectFailed",
                Some(*user_id),
                format!("❌ reconnect gave up after {attempts} tries"),
            ),
            ReconnectNotice::Stopped { user_id, reason } => fork_webhook_push(
                app,
                "NotifyReconnectFailed",
                Some(*user_id),
                format!("❌ reconnect stopped ({reason:?})"),
            ),
            _ => {}
        }
    }
}

/// Settings › Discord alerts: "Send a test message".
#[tauri::command]
async fn fork_webhook_test(url: String) -> Result<(), String> {
    if !fork_extras_on() {
        return Err("Not available in this build.".to_string());
    }
    fork_post_webhook(&url, "✅ Alt ID Manager: test message. Alerts will arrive here.").await
}

/// The last send error (`None` = the last message went through).
#[tauri::command]
fn fork_webhook_last_error() -> Option<String> {
    FORK_WEBHOOK_LAST_ERROR.lock().ok().and_then(|e| e.clone())
}

#[cfg(test)]
mod fork_extras_tests {
    use super::*;

    #[test]
    fn memory_limit_parses_like_the_screen() {
        assert_eq!(fork_parse_memory_limit(None), None);
        assert_eq!(fork_parse_memory_limit(Some(" ")), None);
        assert_eq!(fork_parse_memory_limit(Some("off")), Some(0));
        assert_eq!(fork_parse_memory_limit(Some("0")), Some(0));
        assert_eq!(fork_parse_memory_limit(Some("100")), Some(256));
        assert_eq!(fork_parse_memory_limit(Some("2048")), Some(2048));
        assert_eq!(fork_parse_memory_limit(Some("abc")), None);
    }

    #[test]
    fn memory_action_trims_then_closes_only_when_asked() {
        let now = 1_000_000;
        // Below the limit, no limit, or still loading: nothing.
        assert_eq!(fork_memory_action(Some(1000), 2048, true, 60_000, None, now), ForkMemoryAction::Nothing);
        assert_eq!(fork_memory_action(Some(5000), 0, true, 60_000, None, now), ForkMemoryAction::Nothing);
        assert_eq!(fork_memory_action(Some(5000), 2048, true, 10_000, None, now), ForkMemoryAction::Nothing);
        // Over: trim first.
        assert_eq!(fork_memory_action(Some(3000), 2048, true, 60_000, None, now), ForkMemoryAction::Trim);
        // Still over 30 s after the trim: wait.
        assert_eq!(fork_memory_action(Some(3000), 2048, true, 60_000, Some(now - 30_000), now), ForkMemoryAction::Nothing);
        // A minute later: close only with the option on.
        assert_eq!(fork_memory_action(Some(3000), 2048, true, 120_000, Some(now - 60_000), now), ForkMemoryAction::Close);
        assert_eq!(fork_memory_action(Some(3000), 2048, false, 120_000, Some(now - 60_000), now), ForkMemoryAction::Nothing);
        // Without closing, trim again after 5 minutes.
        assert_eq!(fork_memory_action(Some(3000), 2048, false, 600_000, Some(now - 300_000), now), ForkMemoryAction::Trim);
    }

    #[test]
    fn growth_restart_needs_three_times_the_baseline_and_a_real_size() {
        assert!(!fork_growth_restart_due(None, Some(9_000)));
        assert!(!fork_growth_restart_due(Some(800), Some(2_000)), "2.5x");
        assert!(fork_growth_restart_due(Some(800), Some(2_400)), "3x");
        assert!(!fork_growth_restart_due(Some(300), Some(1_000)), "3x but small");
        assert!(!fork_growth_restart_due(Some(800), None));
    }

    #[test]
    fn cpu_choice_prefers_the_account() {
        let c = fork_cpu_choice(Some("low"), Some("10"), "below", "50");
        assert_eq!(c, ForkCpuChoice { priority: Some("low"), cap: Some(10) });
        let c = fork_cpu_choice(None, None, "below", "50");
        assert_eq!(c, ForkCpuChoice { priority: Some("below"), cap: Some(50) });
        let c = fork_cpu_choice(Some("leave"), Some("0"), "below", "50");
        assert_eq!(c, ForkCpuChoice { priority: None, cap: None });
        let c = fork_cpu_choice(None, Some("1"), "", "");
        assert_eq!(c, ForkCpuChoice { priority: None, cap: Some(5) });
    }

    #[test]
    fn only_discord_webhooks_are_accepted() {
        assert!(fork_valid_webhook_url("https://discord.com/api/webhooks/123456/abcdefghijk"));
        assert!(fork_valid_webhook_url(" https://discordapp.com/api/webhooks/123456/abcdefghijk "));
        assert!(!fork_valid_webhook_url("http://discord.com/api/webhooks/123456/abcdefghijk"));
        assert!(!fork_valid_webhook_url("https://example.com/api/webhooks/123456/abcdefghijk"));
        assert!(!fork_valid_webhook_url("https://discord.com.evil.io/api/webhooks/123456/abc"));
        assert!(!fork_valid_webhook_url("https://discord.com/api/webhooks/"));
    }

    #[test]
    fn quiet_hours_cross_midnight() {
        assert!(fork_in_quiet_hours("23:00", "08:00", 23 * 60 + 30));
        assert!(fork_in_quiet_hours("23:00", "08:00", 7 * 60));
        assert!(!fork_in_quiet_hours("23:00", "08:00", 12 * 60));
        assert!(fork_in_quiet_hours("13:00", "14:00", 13 * 60 + 5));
        assert!(!fork_in_quiet_hours("bad", "08:00", 0));
    }

    #[test]
    fn names_are_masked_and_messages_split() {
        assert_eq!(fork_mask_name("MainAccount"), "Ma********t");
        assert_eq!(fork_mask_name("Bob"), "***");
        let lines: Vec<String> = (0..100).map(|i| format!("{i:03} {}", "x".repeat(40))).collect();
        let parts = fork_split_message(&lines);
        assert!(parts.len() > 1);
        assert!(parts.iter().all(|p| p.chars().count() <= 1900));
        assert_eq!(parts.join("\n").lines().count(), 100);
    }
}

// ── hide from recordings ────────────────────────────────────────────────────

/// `General.HideFromCapture`: keep the app's own windows out of screen
/// recordings, streams and screenshots (Windows display affinity, through
/// Tauri's content protection). The user still sees them; Roblox windows are
/// never touched.
fn fork_apply_capture_privacy(app: &tauri::AppHandle) -> Result<(), String> {
    if !fork_extras_on() {
        return Ok(());
    }
    let hide = app.state::<SettingsStore>().get_bool("General", "HideFromCapture");
    for window in app.webview_windows().values() {
        window.set_content_protected(hide).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Settings › Privacy: turn the option on or off right away.
#[tauri::command]
fn fork_set_hide_from_capture(app: tauri::AppHandle, hide: bool) -> Result<(), String> {
    if !fork_extras_on() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::HideFromCapture));
    }
    app.state::<SettingsStore>()
        .set("General", "HideFromCapture", if hide { "true" } else { "false" })?;
    fork_apply_capture_privacy(&app)
}

// ── custom gradient ─────────────────────────────────────────────────────────

/// Theme › Background gradient: the saved gradient (a one-line JSON object, see
/// src/fork/forkGradient.ts), or `None`.
#[tauri::command]
fn get_custom_gradient(theme: tauri::State<'_, ThemeStore>) -> Option<String> {
    if !fork_extras_on() {
        return None;
    }
    theme.custom_gradient()
}

#[tauri::command]
fn set_custom_gradient(theme: tauri::State<'_, ThemeStore>, gradient: String) -> Result<(), String> {
    if !fork_extras_on() {
        return Err(crate::license::pro_required_error(crate::license::ProFeature::CustomGradient));
    }
    theme.set_custom_gradient(&gradient)
}
