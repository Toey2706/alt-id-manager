import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Radio } from "lucide-react";
import i18n, { normalizeLanguage } from "../i18n";
import { useTr } from "../i18n/text";
import { PageShell } from "../components/pages/PageShell";
import { Button } from "../components/ui/Button";

interface LiveTile {
  userId: number;
  name: string;
  png: string | null;
  /** Why there is no picture (minimized, not responding...). */
  note: string | null;
}

/** Columns for `n` tiles in a box of this aspect ratio (16:9 tiles). Pure. */
export function liveColumns(n: number, width: number, height: number): number {
  if (n <= 1) return 1;
  let best = 1;
  let bestSize = 0;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const tileW = Math.min(width / cols, ((height / rows) * 16) / 9);
    if (tileW > bestSize) {
      bestSize = tileW;
      best = cols;
    }
  }
  return best;
}

const REFRESH_MS = 1000;

/**
 * Alt ID Manager: the Live window (`?view=live`). Every account opened by the
 * app, in a grid, refreshed about once a second (`window_snapshot`, the same
 * picture AFK mode's preview uses). A minimized window cannot be drawn.
 */
export function ForkLiveWindow() {
  const t = useTr();
  const [tiles, setTiles] = useState<LiveTile[]>([]);
  const [showNames, setShowNames] = useState(true);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const busy = useRef(false);

  useEffect(() => {
    void invoke<Record<string, Record<string, string>>>("get_all_settings").then(
      (all) => {
        if (all?.General?.Language) void i18n.changeLanguage(normalizeLanguage(all.General.Language));
        setShowNames((all?.Live?.ShowNames ?? "true") !== "false");
      },
      () => {}
    );
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    let alive = true;
    async function refresh() {
      if (busy.current) return;
      busy.current = true;
      try {
        const [running, accounts] = await Promise.all([
          invoke<{ user_id: number }[]>("get_running_instances").catch(() => []),
          invoke<{ UserID: number; Username: string; Alias?: string }[]>("get_accounts").catch(() => []),
        ]);
        const names = new Map(accounts.map((a) => [a.UserID, a.Alias?.trim() || a.Username]));
        const next: LiveTile[] = [];
        for (const r of running) {
          try {
            const snap = await invoke<{ pngBase64: string }>("window_snapshot", { userId: r.user_id, maxWidth: 480 });
            next.push({ userId: r.user_id, name: names.get(r.user_id) ?? String(r.user_id), png: snap.pngBase64, note: null });
          } catch (e) {
            next.push({ userId: r.user_id, name: names.get(r.user_id) ?? String(r.user_id), png: null, note: String(e) });
          }
        }
        if (alive) setTiles(next);
      } finally {
        busy.current = false;
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const cols = liveColumns(tiles.length, size.w, size.h);
  return (
    <div data-testid="fork-live" className="h-screen w-screen bg-black text-white overflow-hidden">
      {tiles.length === 0 ? (
        <div className="h-full flex items-center justify-center text-white/60 text-[14px]">{t("No accounts in game")}</div>
      ) : (
        <div className="grid h-full w-full gap-1 p-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {tiles.map((tile) => (
            <div key={tile.userId} className="relative bg-neutral-900 flex items-center justify-center overflow-hidden">
              {tile.png ? (
                <img alt={tile.name} src={`data:image/png;base64,${tile.png}`} className="max-w-full max-h-full object-contain" />
              ) : (
                <span className="text-white/50 text-[12px]">{tile.note === "minimized" ? t("Minimized") : "…"}</span>
              )}
              {showNames && (
                <span className="absolute start-1 top-1 rounded bg-black/60 px-1.5 py-0.5 text-[11px]">{tile.name}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The Live page of the sidebar: open or close the Live window. */
export function ForkLivePage({ active, onLeave }: { active: boolean; onLeave: () => void }) {
  const t = useTr();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (active) void invoke<boolean>("fork_live_is_open").then((v) => setOpen(v === true), () => {});
  }, [active]);
  if (!active) return null;
  return (
    <PageShell title={t("Alt ID Manager Live")} onLeave={onLeave}>
      <div className="flex flex-col gap-3 max-w-[640px]" data-testid="fork-live-page">
        <p className="text-[12.5px] theme-muted">{t("A live grid of every account's window, ready to stream.")}</p>
        <div>
          <Button
            variant="tinted"
            onClick={() => {
              setError(null);
              void invoke<boolean>("fork_live_toggle").then(
                (v) => setOpen(v === true),
                (e) => setError(String(e))
              );
            }}
          >
            <Radio size={14} aria-hidden="true" />
            {open ? t("Close") : t("Open")}
          </Button>
        </div>
        {error && <p className="text-red-400 text-[12px]">{error}</p>}
      </div>
    </PageShell>
  );
}
