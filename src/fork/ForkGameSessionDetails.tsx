import { useTranslation } from "react-i18next";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { useAccountLabel } from "../hooks/useAccountLabel";
import type { GameSession, GameSessionAccount, SessionEnd } from "../types";
import { formatDuration, formatWhen } from "../utils/sessionHistory";

const END_LABEL: Record<SessionEnd, string> = {
  ongoing: "In game",
  left: "Left the game",
  dropped: "Dropped",
  teleported: "Left the game",
  closed: "Closed",
  appClosed: "Closed",
  unknown: "Left the game",
  moderated: "Moderated",
};

/**
 * Alt ID Manager: the per-account detail of one game session (opened from the
 * session row). Shows who played, when they joined and left, how long, how
 * many drops and rejoins, and how it ended.
 */
export function ForkGameSessionDetails({ session, now }: { session: GameSession; asOf: number; now: number }) {
  const t = useTr();
  const { i18n } = useTranslation();
  const { accounts } = useStore();
  const label = useAccountLabel();
  const byId = new Map(accounts.map((a) => [a.UserID, a]));

  if (session.accounts.length === 0) return null;
  return (
    <ul data-testid="fork-session-details" className="flex flex-col gap-1 px-3 pb-2 pt-1">
      {session.accounts.map((acc: GameSessionAccount) => {
        const playMs = acc.leftAt === null && session.ongoing ? Math.max(acc.playMs, now - acc.joinedAt) : acc.playMs;
        return (
          <li
            key={acc.userId}
            className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_auto_auto] items-center gap-3 rounded-md px-2 py-1 text-[12px] hover:bg-[var(--panel-hover,transparent)]"
          >
            <span className="truncate font-medium text-[var(--ink)]">{label(byId.get(acc.userId), acc.userId)}</span>
            <span className="truncate theme-muted tabular-nums">
              {formatWhen(acc.joinedAt, now, t, i18n.language)}
              {acc.leftAt !== null ? ` → ${formatWhen(acc.leftAt, now, t, i18n.language)}` : ""}
            </span>
            <span className="theme-muted tabular-nums">
              {formatDuration(playMs)}
              {acc.drops > 0 ? ` · ${acc.drops === 1 ? t("1 drop") : t("{{count}} drops", { count: acc.drops })}` : ""}
              {acc.rejoins > 0 ? ` · ${t("{{count}} rejoins", { count: acc.rejoins })}` : ""}
            </span>
            <span className="text-end theme-muted">
              {t(END_LABEL[acc.end] ?? "Left the game")}
              {acc.code !== null ? ` (${acc.code})` : ""}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
