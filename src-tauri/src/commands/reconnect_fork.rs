// Alt ID Manager fork: the auto-reconnect driver.
//
// The upstream free source keeps the reconnect state machine (`ReconnectBook`)
// and the target rules (`reconnect_target`), but the loop that feeds the book
// and relaunches accounts is only in the paid build. This file is our own loop:
// on every health-monitor pass it
//   1. turns each drop (and each client trouble) into a `ReconnectDrop`,
//   2. lets the book decide what to do (`tick`),
//   3. relaunches the accounts whose turn came, through the normal launch
//      path (`launch_roblox_windows` with the session refresh off), and
//   4. writes the outcome to the session history and the Session page.
// It only runs in the fork (`fork_reconnect_on`). Only clients the app opened
// are reconnected; clients opened from the website are left alone (the book
// stops with `OpenedOutsideApp`). Pending reconnects are not saved to disk:
// closing the app forgets them.

/// One pass of the fork's reconnect loop (called by the health monitor).
#[cfg(target_os = "windows")]
fn fork_reconnect_tick(app: &tauri::AppHandle, notices: &[HealthNotice]) {
    recording_after_join_tick(app);
    let now_ms = chrono::Utc::now().timestamp_millis();
    let tracked = platform::windows::tracker().get_all();
    let views: HashMap<i64, ClientHealthView> = CLIENT_HEALTH_VIEWS
        .lock()
        .map(|v| v.clone())
        .unwrap_or_default();

    let settings = app.state::<SettingsStore>();
    let global_default = settings.get_bool("General", "AutoReconnect");
    let same_server = settings.get_string("General", "ReconnectSameServer").trim() != "false";
    let delays = parse_reconnect_delays(&settings.get_string("General", "ReconnectDelays"));
    let account_choice: HashMap<i64, Option<String>> = app
        .state::<AccountStore>()
        .get_all()
        .map(|list| {
            list.into_iter()
                .map(|a| (a.user_id, a.fields.get("AutoReconnect").cloned()))
                .collect()
        })
        .unwrap_or_default();
    let enabled_for =
        |uid: i64| reconnect_enabled(account_choice.get(&uid).cloned().flatten().as_deref(), global_default, false);
    let botting = current_botting_status();
    let target_for = |uid: i64, kind: DropKind| {
        reconnect_target(
            launched_target_of(uid).as_ref(),
            views.get(&uid).and_then(|v| v.destination.as_ref()),
            kind,
            same_server,
        )
    };

    with_reconnect_book(|book| book.set_delays(delays));

    let mut changes: Vec<ReconnectNotice> = Vec::new();
    let mut skipped: Vec<(i64, NotAttempted)> = Vec::new();
    let mut feed = |input: ReconnectDrop| {
        let user_id = input.user_id;
        let (notice, why) = with_reconnect_book(|book| book.on_drop_decided(input, now_ms, true));
        changes.extend(notice);
        if let Some(why) = why {
            skipped.push((user_id, why));
        }
    };

    // Clients that froze, closed while loading or had the join refused.
    for (user_id, pid, trouble) in watch_client_troubles(&tracked, &views, now_ms) {
        let (drop, pace, error, _line) = trouble_drop(trouble, now_ms);
        let adopted = tracked.iter().any(|p| p.user_id == user_id && p.pid == pid && p.adopted);
        let target = target_for(user_id, drop.kind);
        feed(ReconnectDrop {
            user_id,
            pid: Some(pid),
            adopted,
            drop,
            enabled: enabled_for(user_id),
            auto_rejoin: managed_by_auto_rejoin(&botting, user_id),
            target,
            pace,
            error: Some(error.to_string()),
            never_joined: !views.get(&user_id).is_some_and(|v| v.in_game),
        });
    }

    // Drops the monitor read from the Roblox log, and accounts that came back.
    let mut recovered: Vec<i64> = Vec::new();
    for notice in notices {
        match notice {
            HealthNotice::Dropped { user_id, drop, adopted } => {
                let target = target_for(*user_id, drop.kind);
                feed(ReconnectDrop {
                    user_id: *user_id,
                    pid: views.get(user_id).map(|v| v.pid),
                    adopted: *adopted,
                    drop: drop.clone(),
                    enabled: enabled_for(*user_id),
                    auto_rejoin: managed_by_auto_rejoin(&botting, *user_id),
                    target,
                    pace: AttemptPace::Normal,
                    error: None,
                    never_joined: false,
                });
            }
            HealthNotice::Recovered { user_id } => recovered.push(*user_id),
            _ => {}
        }
    }
    for user_id in recovered {
        changes.extend(with_reconnect_book(|book| book.on_recovered(user_id)));
    }

    // What the book sees of each account it follows.
    let observe = |user_id: i64, watched: Option<u32>| {
        let current = tracked.iter().find(|p| p.user_id == user_id);
        let current_view = current.and_then(|p| views.get(&user_id).filter(|v| v.pid == p.pid));
        let watched_view = watched.and_then(|pid| views.get(&user_id).filter(|v| v.pid == pid));
        let watched_alive = watched.is_some_and(|pid| tracked.iter().any(|p| p.pid == pid));
        ReconnectObservation {
            enabled: enabled_for(user_id),
            auto_rejoin: managed_by_auto_rejoin(&botting, user_id),
            tracked_pid: current.map(|p| p.pid),
            tracked_adopted: current.is_some_and(|p| p.adopted),
            tracked_in_game: current_view.is_some_and(|v| v.in_game),
            watched_exited: watched.is_some() && watched_view.map_or(!watched_alive, |v| v.exited),
            watched_closed_by_app: watched.is_some_and(platform::windows::was_terminated_by_app),
            watched_in_game: watched_view.is_some_and(|v| v.in_game),
            watched_log_found: watched_view.is_some_and(|v| v.log_found),
            watched_drop: watched_view.and_then(|v| v.drop.clone()),
        }
    };
    let (actions, tick_notices) = with_reconnect_book(|book| book.tick(now_ms, observe));
    changes.extend(tick_notices);

    record_not_attempted_history(app, &skipped);
    let had_changes = !changes.is_empty()
        || !actions.is_empty()
        || FORK_RECONNECT_DIRTY.swap(false, std::sync::atomic::Ordering::SeqCst);
    fork_record_reconnect_notices(app, &changes, now_ms);

    for action in actions {
        let ReconnectAction::Attempt { user_id, target, .. } = action;
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let outcome = fork_reconnect_attempt(&app, user_id, &target).await;
            let now_ms = chrono::Utc::now().timestamp_millis();
            let notice = with_reconnect_book(|book| book.attempt_finished(user_id, outcome, now_ms));
            fork_record_reconnect_notices(&app, &notice.into_iter().collect::<Vec<_>>(), now_ms);
            emit_reconnect_status(&app);
        });
    }
    if had_changes {
        emit_reconnect_status(app);
    }
}

/// Final outcomes (reconnected, came back, stopped…) go to the session history.
fn fork_record_reconnect_notices(app: &tauri::AppHandle, notices: &[ReconnectNotice], now_ms: i64) {
    if notices.is_empty() {
        return;
    }
    let facts: HashMap<i64, ReconnectFacts> = notices
        .iter()
        .filter_map(|n| match n {
            ReconnectNotice::Reconnected { user_id }
            | ReconnectNotice::BackByItself { user_id }
            | ReconnectNotice::GaveUp { user_id, .. }
            | ReconnectNotice::Stopped { user_id, .. }
            | ReconnectNotice::Cancelled { user_id } => Some(*user_id),
            _ => None,
        })
        .map(|uid| (uid, with_reconnect_book(|book| book.take_facts(uid))))
        .collect();
    append_reconnect_lines(app, &reconnect_history_events(notices, &facts, now_ms), now_ms);
    fork_webhook_reconnect_notices(app, notices);
}

/// One relaunch: the normal launch of one account, without refreshing the
/// session (nobody is watching; an expired session stops the reconnect).
#[cfg(target_os = "windows")]
async fn fork_reconnect_attempt(app: &tauri::AppHandle, user_id: i64, target: &ReconnectTarget) -> AttemptOutcome {
    let tracker = platform::windows::tracker();
    // Back in game already (Roblox reconnected by itself).
    let in_game = CLIENT_HEALTH_VIEWS
        .lock()
        .ok()
        .and_then(|views| {
            let pid = tracker.get_pid(user_id)?;
            views.get(&user_id).filter(|v| v.pid == pid).map(|v| v.in_game)
        })
        .unwrap_or(false);
    if in_game {
        return AttemptOutcome::AlreadyInGame;
    }
    // Another launch is running: the book tries again in a few seconds.
    if launch_queue_busy() {
        return AttemptOutcome::Busy;
    }
    let request = LaunchRequest {
        place_id: target.place_id,
        job_id: target.job_id.clone(),
        launch_data: target.launch_data.clone(),
        follow_user: false,
        join_vip: target.join_vip,
        link_code: target.link_code.clone(),
        shuffle_job: false,
        follow_user_id: None,
    };
    let sequence = match launch_queue_admit(app, &[user_id], &request).await {
        Ok(Admitted::Started(sequence)) => sequence,
        Ok(Admitted::Appended(_)) => return AttemptOutcome::Busy,
        Err(error) => return attempt_outcome_for_launch_error(&error),
    };
    let started = std::time::Instant::now();
    let result = launch_roblox_windows(
        app.clone(),
        &sequence,
        app.state::<AccountStore>(),
        app.state::<SettingsStore>(),
        app.state::<data::versions::VersionsCatalogStore>(),
        user_id,
        target.place_id,
        target.job_id.clone(),
        target.launch_data.clone(),
        false,
        target.join_vip,
        target.link_code.clone(),
        Some(false),
        false,
    )
    .await;
    if let Err(err) = &result {
        sequence.mark(user_id, LaunchQueueState::Failed, Some(err.clone()));
    }
    let pid = result.is_ok().then(|| tracker.get_pid(user_id)).flatten();
    let previous = PreviousLaunch { user_id, started, pid };
    if sequence.has_queued_or_finish() {
        tokio::spawn(async move {
            let _ = run_launch_queue_windows(&sequence, Some(previous)).await;
            sequence.finish();
            let _ = sequence.app.emit("launch-complete", serde_json::json!({}));
        });
    }
    match (result, pid) {
        (Ok(()), Some(pid)) => AttemptOutcome::Launched { pid },
        (Ok(()), None) => AttemptOutcome::Failed(RECONNECT_ERROR_DID_NOT_START.to_string()),
        (Err(error), _) => attempt_outcome_for_launch_error(&error),
    }
}
