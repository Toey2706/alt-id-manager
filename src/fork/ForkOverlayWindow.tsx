import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import i18n, { normalizeLanguage } from "../i18n";
import { useTr } from "../i18n/text";

/** The pieces of the backend answers the overlay reads (all read-only). */
interface OverlayAccount {
  UserID: number;
  Username: string;
  Alias?: string;
}
interface OverlayInstance {
  user_id: number;
  adopted: boolean;
  health: { inGame: boolean; notResponding: boolean; drop: { code: number | null } | null } | null;
}
interface OverlayReconnect {
  userId: number;
  phase: string;
  attempt: number;
}
interface OverlayDrop {
  at: number;
  userId: number;
  code: number | null;
  category: string;
}
interface OverlayState {
  afkActive: boolean;
  afkCount: number;
  names: Map<number, string>;
  running: OverlayInstance[];
  reconnecting: OverlayReconnect[];
  drops: OverlayDrop[];
}

const EMPTY: OverlayState = { afkActive: false, afkCount: 0, names: new Map(), running: [], reconnecting: [], drops: [] };
const POLL_MS = 2_000;
const DROPS_EVERY = 8; // drop report: every 8 polls (16 s)

/** `Overlay.Opacity`: 30-100 %, the background only; text stays solid. */
export function overlayOpacity(raw: string | undefined): number {
  const n = Number((raw ?? "").trim());
  if (!Number.isFinite(n) || n <= 0) return 0.9;
  return Math.min(100, Math.max(30, n)) / 100;
}

/**
 * Alt ID Manager: the overlay window (`?view=overlay`, commands/fork_overlay.rs).
 * Asks the backend every 2 s; it never changes anything except closing itself.
 */
export function ForkOverlayWindow() {
  const t = useTr();
  const [state, setState] = useState<OverlayState>(EMPTY);
  const [opacity, setOpacity] = useState(0.9);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    html.style.background = "transparent";
    body.style.background = "transparent";
    void invoke<Record<string, Record<string, string>>>("get_all_settings").then(
      (all) => {
        if (all?.General?.Language) void i18n.changeLanguage(normalizeLanguage(all.General.Language));
        setOpacity(overlayOpacity(all?.Overlay?.Opacity));
      },
      () => {}
    );
  }, []);

  useEffect(() => {
    let alive = true;
    let tick = 0;
    let drops: OverlayDrop[] = [];
    async function poll() {
      const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
      const wantDrops = tick % DROPS_EVERY === 0;
      tick += 1;
      const [afk, running, reconnect, accounts, report] = await Promise.all([
        safe(invoke<{ active: boolean; accounts: unknown[] }>("get_afk_mode_status"), { active: false, accounts: [] }),
        safe(invoke<OverlayInstance[]>("get_running_instances"), []),
        safe(invoke<{ entries: OverlayReconnect[] }>("get_auto_reconnect_status"), { entries: [] }),
        safe(invoke<OverlayAccount[]>("get_accounts"), []),
        wantDrops ? safe(invoke<{ recent: OverlayDrop[] }>("get_drop_report", { periodDays: 1 }), { recent: drops }) : Promise.resolve({ recent: drops }),
      ]);
      drops = report?.recent ?? [];
      if (!alive) return;
      setState({
        afkActive: afk?.active === true,
        afkCount: afk?.accounts?.length ?? 0,
        names: new Map((accounts ?? []).map((a) => [a.UserID, a.Alias?.trim() || a.Username])),
        running: running ?? [],
        reconnecting: (reconnect?.entries ?? []).filter((e) => e.phase !== "stopped" && e.phase !== "gaveUp"),
        drops: drops.slice(0, 5),
      });
    }
    void poll();
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const nameOf = (id: number) => state.names.get(id) ?? String(id);
  const reconnectingIds = new Set(state.reconnecting.map((r) => r.userId));
  const statusOf = (i: OverlayInstance) =>
    reconnectingIds.has(i.user_id)
      ? { text: t("Reconnecting"), tone: "text-sky-300" }
      : i.health?.drop
        ? { text: t("Dropped"), tone: "text-red-300" }
        : i.health?.notResponding
          ? { text: t("Not responding"), tone: "text-amber-300" }
          : i.health?.inGame
            ? { text: t("In game"), tone: "text-emerald-300" }
            : { text: "…", tone: "text-white/60" };
  const waiting = state.reconnecting.filter((r) => !state.running.some((i) => i.user_id === r.userId));

  return (
    <div
      data-testid="fork-overlay"
      className="h-screen w-screen overflow-hidden rounded-xl border border-white/15 text-white text-[12px] flex flex-col"
      style={{ background: `rgba(16, 18, 24, ${opacity})` }}
    >
      <header data-tauri-drag-region className="flex items-center gap-2 px-3 py-2 border-b border-white/10 cursor-move select-none">
        <span data-tauri-drag-region className="font-semibold flex-1">
          Alt ID Manager
        </span>
        <button
          type="button"
          aria-label={t("Close overlay")}
          title={t("Close overlay")}
          onClick={() => void invoke("fork_overlay_toggle")}
          className="rounded p-0.5 hover:bg-white/15"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto px-3 py-2 flex flex-col gap-3">
        <section>
          <div className="flex items-center justify-between">
            <span className="text-white/70">{t("AFK mode")}</span>
            <span data-testid="overlay-afk" className={state.afkActive ? "text-emerald-300" : "text-white/50"}>
              {state.afkActive ? `${t("On")} · ${state.afkCount}` : t("Off")}
            </span>
          </div>
        </section>
        <section>
          <div className="text-white/70 mb-1">
            {t("In game")} · {state.running.length}
          </div>
          <ul data-testid="overlay-running" className="flex flex-col gap-0.5">
            {state.running.map((i) => {
              const s = statusOf(i);
              return (
                <li key={i.user_id} className="flex items-center justify-between gap-2">
                  <span className="truncate">{nameOf(i.user_id)}</span>
                  <span className={`shrink-0 ${s.tone}`}>{s.text}</span>
                </li>
              );
            })}
            {waiting.map((r) => (
              <li key={`r${r.userId}`} className="flex items-center justify-between gap-2">
                <span className="truncate">{nameOf(r.userId)}</span>
                <span className="shrink-0 text-sky-300">{t("Reconnecting")}</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <div className="text-white/70 mb-1">{t("Recent drops")}</div>
          {state.drops.length === 0 ? (
            <div className="text-white/50">{t("No drops in the last 24 h.")}</div>
          ) : (
            <ul data-testid="overlay-drops" className="flex flex-col gap-0.5">
              {state.drops.map((d) => (
                <li key={`${d.userId}-${d.at}`} className="flex items-center justify-between gap-2">
                  <span className="truncate">{nameOf(d.userId)}</span>
                  <span className="shrink-0 text-white/60">
                    {new Date(d.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    {d.code != null ? ` · ${d.code}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
