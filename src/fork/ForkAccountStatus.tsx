import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ShieldCheck } from "lucide-react";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { moderationLabel } from "../utils/moderation";
import type { Account, ModerationStatus, TermsState } from "../types";

type SessionOutcome = "valid" | "invalid" | "banned" | "otherAccount" | "unknown";

interface StatusResult {
  session: SessionOutcome;
  sessionModerated: boolean;
  sessionDetail: string | null;
  moderation: ModerationStatus | null;
  terms: TermsState | null;
}

/** The verdict on top: fine, or what needs attention first. Pure, so it is tested. */
export function accountVerdict(r: StatusResult): "good" | "attention" | "banned" | "unknown" {
  if (r.session === "banned" || r.moderation?.state === "banned" || r.moderation?.state === "terminated") return "banned";
  if (r.session === "unknown") return "unknown";
  if (
    r.session !== "valid" ||
    r.sessionModerated ||
    (r.moderation && r.moderation.state !== "clean") ||
    r.terms?.kind === "pending"
  ) {
    return "attention";
  }
  return "good";
}

/**
 * Alt ID Manager: Account status. One click runs every read-only check this
 * app already has (session without refresh, ban status, terms) and puts a
 * verdict on top. Nothing is signed out or accepted.
 */
export function ForkAccountStatus({ account }: { account: Account }) {
  const t = useTr();
  const store = useStore();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<StatusResult | null>(null);

  async function run() {
    setBusy(true);
    try {
      const [session, moderation, terms] = await Promise.all([
        invoke<{ outcome: SessionOutcome; moderated: boolean; detail: string | null }>("recheck_account_session", {
          userId: account.UserID,
        }).catch((e) => ({ outcome: "unknown" as const, moderated: false, detail: String(e) })),
        store.checkModeration(account.UserID, { force: true, quiet: true }).catch(() => null),
        store.checkTerms(account.UserID).catch(() => null),
      ]);
      setResult({
        session: session.outcome,
        sessionModerated: session.moderated,
        sessionDetail: session.detail,
        moderation,
        terms,
      });
    } finally {
      setBusy(false);
    }
  }

  const verdict = result ? accountVerdict(result) : null;
  const verdictText =
    verdict === "good" ? t("All good") : verdict === "banned" ? t("Banned") : verdict === "attention" ? t("Needs attention") : verdict ? "?" : null;
  const tone =
    verdict === "good" ? "text-emerald-400" : verdict === "banned" ? "text-red-400" : verdict === "attention" ? "text-amber-400" : "theme-muted";
  const sessionText = !result
    ? null
    : result.session === "valid"
      ? t("Valid")
      : result.session === "banned"
        ? t("Banned")
        : result.session === "unknown"
          ? (result.sessionDetail ?? "?")
          : t("Invalid");

  return (
    <div data-testid="fork-account-status" className="flex flex-col gap-1 py-1">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[12.5px]">
          <ShieldCheck size={15} strokeWidth={1.75} aria-hidden="true" />
          {t("Account status")}
          {verdictText && (
            <strong data-testid="account-verdict" className={`ms-1 ${tone}`}>
              {verdictText}
            </strong>
          )}
        </span>
        <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={busy} onClick={() => void run()}>
          {busy ? t("Checking...") : t("Check account")}
        </button>
      </div>
      {result && (
        <ul className="text-[11.5px] theme-muted ps-6 flex flex-col gap-0.5">
          <li>
            {t("Session")}: {sessionText}
          </li>
          <li>
            {t("Ban status")}: {result.moderation ? moderationLabel(result.moderation, t) : "?"}
          </li>
          <li>
            {t("Terms")}: {result.terms?.kind === "pending" ? t("Needs attention") : result.terms?.kind === "none" ? t("All good") : "?"}
          </li>
        </ul>
      )}
    </div>
  );
}
