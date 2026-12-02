import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { useAccountLabel } from "../hooks/useAccountLabel";
import { useGameIdentity } from "../hooks/useGameIdentity";
import type { DropCategory, DropCategoryRow, DropDetail, DropReport } from "../types";
import { formatDuration, formatWhen } from "../utils/sessionHistory";
import { Button } from "../components/ui/Button";

const PERIODS = [
  [1, "24 h"],
  [7, "7 days"],
  [30, "30 days"],
] as const;

const CATEGORY_LABEL: Record<DropCategory, string> = {
  network: "Lost connection",
  kicked: "Kicked by the game",
  idle: "Kicked for being idle",
  elsewhere: "Same account opened elsewhere",
  serverShutdown: "Server shut down or rebooted",
  client: "Roblox crashed or closed",
  joinFailed: "Teleport or join failed",
  blocked: "Refused by Roblox",
  unknown: "Unknown reason",
};

/** Hints the app already ships for each reason (same strings as upstream's report). */
const CATEGORY_TIPS: Record<DropCategory, string[]> = {
  network: [
    "Use a cable instead of Wi-Fi, or move closer to the router: Wi-Fi drops are the most common cause.",
    "If several accounts drop at the same time, restart the router or check with your internet provider.",
    "Turn off VPNs and proxies while playing.",
  ],
  kicked: [
    "The game removed the account. The game's message usually says why.",
    "Many games kick for being AFK, anti-cheat or a full server: check the game's rules.",
  ],
  idle: ["Roblox removes accounts that stand still for about 20 minutes.", "Turn on AFK mode to keep the accounts active."],
  elsewhere: [
    "The same account was opened on another device, in the browser or by another app.",
    "Close the other session, or don't open this account in two places at once.",
  ],
  serverShutdown: [
    "The game's server closed, often for an update. This is not your PC or Alt ID Manager.",
    "Join again: you usually land in a new server.",
  ],
  client: [
    "Lower the graphics and frame rate of the accounts you're not playing.",
    "Open fewer clients at once when the PC is low on memory.",
  ],
  joinFailed: [
    "The game refused the teleport or the join (server full, ended or busy).",
    "Try again in a moment, or pick another server.",
  ],
  blocked: [
    "Roblox refused this account, this network or this game.",
    "Check that the account is not banned or restricted in this game.",
  ],
  unknown: ["If it keeps happening, copy the report and send it to support."],
};

const RECOVERY_LABEL: Record<string, string> = {
  reconnected: "Reconnected",
  backByItself: "Came back by itself",
  rejoined: "Joined again",
  gaveUp: "Reconnect gave up",
  stopped: "Reconnect stopped",
};

const BUCKETS = 28;

/**
 * Alt ID Manager: the drop report, computed by the backend from the local
 * session history (`get_drop_report`). Same layout and wording as the locked
 * preview, with real numbers.
 */
export function ForkDropReport() {
  const t = useTr();
  const { i18n } = useTranslation();
  const [periodDays, setPeriodDays] = useState<number>(7);
  const [report, setReport] = useState<DropReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    setError(null);
    invoke<DropReport>("get_drop_report", { periodDays })
      .then((r) => {
        if (!alive) return;
        setReport(r);
        setNow(Date.now());
      })
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [periodDays]);

  const stale = report !== null && report.periodDays !== periodDays;
  const hours = report ? report.playMs / 3_600_000 : 0;
  const perHour = report && hours > 0 ? report.total / hours : 0;

  return (
    <div data-testid="drop-reasons" className="drop-report" data-stale={stale ? "" : undefined}>
      <header className="drop-report-head">
        <h2 className="drop-report-title">{t("Drops")}</h2>
        <div className="drop-report-tools" role="group" aria-label={t("Period")}>
          {PERIODS.map(([days, label]) => (
            <Button
              key={days}
              size="sm"
              variant={periodDays === days ? "tinted" : "ghost"}
              aria-pressed={periodDays === days}
              onClick={() => setPeriodDays(days)}
            >
              {t(label)}
            </Button>
          ))}
        </div>
      </header>

      {error && <p className="drop-report-hint">{error}</p>}
      {!report && !error && <p className="drop-report-loading">{t("Loading...")}</p>}
      {report && (
        <>
          <dl className="drop-stats">
            <Stat label={t("Drops")} value={String(report.total)} />
            <Stat label={t("Accounts affected")} value={`${report.accountsDropped} / ${report.accountsPlayed}`} />
            <Stat label={t("Time in game")} value={formatDuration(report.playMs)} />
            <Stat label={t("Drops per hour in game")} value={perHour.toFixed(1)} />
          </dl>

          {report.total === 0 ? (
            <p className="drop-report-empty">{periodDays === 1 ? t("No drops in the last 24 h.") : t("Nothing stands out: no pattern in these drops is strong enough to point at one cause.")}</p>
          ) : (
            <>
              <div className="drop-report-grid">
                <section className="session-card drop-card">
                  <div className="drop-card-head">
                    <h3 className="drop-card-title">{t("Top reasons")}</h3>
                    <Legend />
                  </div>
                  <ol className="drop-rank">
                    {report.categories.map((row) => (
                      <ReasonRow key={row.category} row={row} max={report.categories[0]?.count ?? 1} total={report.total} />
                    ))}
                  </ol>
                </section>

                <section className="session-card drop-card">
                  <div className="drop-card-head">
                    <h3 className="drop-card-title">{t("When they dropped")}</h3>
                    <Legend />
                  </div>
                  <Timeline report={report} />
                  {report.togetherMoments > 0 && (
                    <div className="drop-bursts-block">
                      <h4 className="drop-subtitle">{t("Dropped together")}</h4>
                      <p className="text-[12px] theme-muted">
                        {report.togetherMoments === 1
                          ? t("Once, two or more accounts dropped in the same minute.")
                          : t("{{count}} times, two or more accounts dropped in the same minute.", { count: report.togetherMoments })}
                      </p>
                    </div>
                  )}
                </section>
              </div>

              <section className="drop-table-block">
                <div className="drop-table-head">
                  <h3 className="drop-card-title">{t("Each drop")}</h3>
                </div>
                <table className="drop-table">
                  <thead>
                    <tr>
                      <th scope="col" className="drop-col-when">{t("When")}</th>
                      <th scope="col" className="drop-col-account">{t("Account")}</th>
                      <th scope="col" className="drop-col-reason">{t("Reason")}</th>
                      <th scope="col" className="drop-col-code">{t("Code")}</th>
                      <th scope="col" className="drop-col-game">{t("Game")}</th>
                      <th scope="col" className="drop-col-ingame">{t("In game")}</th>
                      <th scope="col" className="drop-col-after">{t("After")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.recent.map((drop) => (
                      <DropRow key={`${drop.at}-${drop.userId}`} drop={drop} now={now} language={i18n.language} />
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="drop-stat">
      <dt className="drop-stat-label">{label}</dt>
      <dd className="drop-stat-value tabular-nums">{value}</dd>
    </div>
  );
}

function ReasonRow({ row, max, total }: { row: DropCategoryRow; max: number; total: number }) {
  const t = useTr();
  const [open, setOpen] = useState(false);
  const { accounts } = useStore();
  const label = useAccountLabel();
  const byId = new Map(accounts.map((a) => [a.UserID, a]));
  const width = max > 0 ? (row.count / max) * 100 : 0;
  const together = row.count > 0 ? (row.together / row.count) * 100 : 0;
  const codes = row.codes.filter((c) => c.code !== null);
  return (
    <li className="drop-rank-item">
      <button type="button" className="drop-rank-row w-full text-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="drop-rank-label">
          <span className="truncate">{t(CATEGORY_LABEL[row.category])}</span>
        </span>
        <span className="drop-rank-track">
          <span className="drop-rank-fill" style={{ width: `${width}%` }}>
            {together > 0 && <span className="drop-rank-together" style={{ width: `${together}%` }} />}
          </span>
        </span>
        <span className="drop-rank-num tabular-nums">
          <span className="drop-rank-count">{row.count}</span>
          <span className="drop-rank-share">{Math.round((row.count / Math.max(1, total)) * 100)}%</span>
        </span>
      </button>
      {open && (
        <div className="px-1 pb-2 pt-1 text-[12px] leading-[1.5]">
          {row.together > 0 && <p className="theme-muted">{t("{{count}} together with other accounts", { count: row.together })}</p>}
          <p className="theme-muted">
            {t("Error codes")}: {codes.length ? codes.map((c) => `${c.code} (${c.count})`).join(", ") : t("none")}
          </p>
          {row.message && (
            <p className="theme-muted">
              {t("Roblox said")}: “{row.message}”
            </p>
          )}
          {row.accounts.length > 0 && (
            <p className="theme-muted">
              {t("Most affected accounts")}: {row.accounts.map((a) => `${label(byId.get(a.id), a.id)} (${a.count})`).join(", ")}
            </p>
          )}
          <p className="mt-1 font-semibold text-[var(--ink)]">{t("Things to try")}</p>
          <ul className="list-disc ps-4">
            {CATEGORY_TIPS[row.category].map((tip) => (
              <li key={tip}>{t(tip)}</li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

function Timeline({ report }: { report: DropReport }) {
  const bars = useMemo(() => {
    const span = Math.max(1, report.asOf - report.since);
    const out = Array.from({ length: BUCKETS }, () => [0, 0]);
    for (const p of report.points) {
      const i = Math.min(BUCKETS - 1, Math.max(0, Math.floor(((p.at - report.since) / span) * BUCKETS)));
      out[i][p.together ? 1 : 0] += 1;
    }
    return out;
  }, [report]);
  const scale = Math.max(1, ...bars.map(([a, b]) => a + b));
  return (
    <div className="drop-hist">
      <div className="drop-hist-plot">
        <span className="drop-hist-grid" style={{ bottom: "50%" }} />
        <div className="drop-hist-bars">
          {bars.map(([alone, together], index) => (
            <span key={index} className="drop-hist-col">
              {alone + together > 0 && (
                <span className="drop-hist-stack" style={{ height: `${((alone + together) / scale) * 100}%` }}>
                  {alone > 0 && <span className="drop-hist-alone" style={{ flexGrow: alone }} />}
                  {together > 0 && <span className="drop-hist-together" style={{ flexGrow: together }} />}
                </span>
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function DropRow({ drop, now, language }: { drop: DropDetail; now: number; language: string }) {
  const t = useTr();
  const { accounts } = useStore();
  const label = useAccountLabel();
  const account = accounts.find((a) => a.UserID === drop.userId);
  const game = useGameIdentity(drop.placeId);
  return (
    <tr className="drop-table-row">
      <td className="drop-col-when tabular-nums">{formatWhen(drop.at, now, t, language)}</td>
      <td className="drop-col-account">{label(account, drop.userId)}</td>
      <td className="drop-col-reason">{t(CATEGORY_LABEL[drop.category])}</td>
      <td className="drop-col-code tabular-nums">{drop.code ?? "—"}</td>
      <td className="drop-col-game">{game?.name ?? (drop.placeId ? String(drop.placeId) : "—")}</td>
      <td className="drop-col-ingame tabular-nums">{formatDuration(drop.inGameMs)}</td>
      <td className="drop-col-after">{drop.recovery ? t(RECOVERY_LABEL[drop.recovery] ?? drop.recovery) : "—"}</td>
    </tr>
  );
}

function Legend() {
  const t = useTr();
  return (
    <p className="drop-legend">
      <span className="drop-legend-item">
        <span className="drop-swatch drop-swatch-together" />
        {t("With other accounts")}
      </span>
      <span className="drop-legend-item">
        <span className="drop-swatch drop-swatch-alone" />
        {t("Alone")}
      </span>
    </p>
  );
}
