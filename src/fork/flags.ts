/**
 * Alt ID Manager fork features (our own implementations of features that the
 * upstream MultiAlt build keeps for PRO). Turned on at build time with
 * `VITE_FORK_FEATURES=true`, so the upstream free tests keep their behavior.
 * The backend only answers these features in the fork as well.
 */
export const FORK_FEATURES: boolean = import.meta.env.VITE_FORK_FEATURES === "true";

/** PRO codes this fork implements itself: their "PRO" badge is hidden. */
const FORK_IMPLEMENTED = new Set<string>([
  "session_history",
  "drop_report",
  "auto_reconnect",
  "discord_webhook",
  "memory_limit",
  "cpu_control",
  "backups",
  "hide_from_capture",
  "best_window_size",
  "overlay",
  "background_windows",
  "memory_growth_restart",
  "launch_presets",
  "account_overrides",
  "account_status",
  "vip_link_check",
  "fastflag_presets",
  "custom_gradient",
  "easy_setup",
  "easy_setup_max",
  "usage_report",
  "avatars",
  "live",
  "webview",
  "groups",
]);

export function forkImplements(feature: string | undefined): boolean {
  return FORK_FEATURES && feature !== undefined && FORK_IMPLEMENTED.has(feature);
}
