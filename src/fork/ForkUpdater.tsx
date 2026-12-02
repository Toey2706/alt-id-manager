import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download } from "lucide-react";
import { useTr } from "../i18n/text";
import { Button } from "../components/ui/Button";

export interface ForkUpdateInfo {
  version: string;
  currentVersion: string;
  notes: string | null;
  date: string | null;
}

/** Downloads and runs the signed installer; the app closes and reopens. */
async function installUpdate(setBusy: (v: boolean) => void, setError: (v: string | null) => void) {
  setBusy(true);
  setError(null);
  try {
    await invoke("fork_update_install");
  } catch (e) {
    setError(String(e));
    setBusy(false);
  }
}

/**
 * Alt ID Manager: a quiet check at start (commands/fork_updater.rs). With a
 * newer signed release on the app's own GitHub page, a banner offers it; the
 * person decides when. No network error is shown at start.
 */
export function ForkUpdateBanner() {
  const t = useTr();
  const [update, setUpdate] = useState<ForkUpdateInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void invoke<ForkUpdateInfo | null>("fork_update_check").then(
      (u) => setUpdate(u ?? null),
      () => {}
    );
  }, []);

  if (!update || dismissed) return null;
  return (
    <div
      role="status"
      data-testid="fork-update-banner"
      className="flex flex-wrap items-center gap-2 border-b theme-border bg-[var(--panel-soft)] px-4 py-2 text-[12.5px]"
    >
      <Download size={14} aria-hidden="true" />
      <span className="font-medium">{t("Update available")}</span>
      <span className="theme-muted">
        {update.currentVersion} → {update.version}
      </span>
      {error && <span className="text-red-400">{error}</span>}
      <span className="ms-auto flex gap-2">
        <Button size="sm" variant="tinted" disabled={busy} onClick={() => void installUpdate(setBusy, setError)}>
          {busy ? t("Downloading update...") : t("Update now")}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDismissed(true)}>
          {t("Later")}
        </Button>
      </span>
    </div>
  );
}

/** Settings › App: check on demand, and update from there. */
export function ForkUpdateSettingsRow() {
  const t = useTr();
  const [state, setState] = useState<"idle" | "checking" | "latest" | "available">("idle");
  const [update, setUpdate] = useState<ForkUpdateInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setState("checking");
    setError(null);
    try {
      const u = await invoke<ForkUpdateInfo | null>("fork_update_check");
      setUpdate(u ?? null);
      setState(u ? "available" : "latest");
    } catch (e) {
      setError(String(e));
      setState("idle");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 py-1 text-[12.5px]" data-testid="fork-update-settings">
      <Button size="sm" variant="secondary" disabled={state === "checking" || busy} onClick={() => void check()}>
        {t("Check for updates")}
      </Button>
      {state === "latest" && <span className="theme-muted">{t("You have the latest version")}</span>}
      {state === "available" && update && (
        <>
          <span>
            {t("Update available")}: {update.version}
          </span>
          <Button size="sm" variant="tinted" disabled={busy} onClick={() => void installUpdate(setBusy, setError)}>
            {busy ? t("Downloading update...") : t("Update now")}
          </Button>
        </>
      )}
      {error && <span className="text-red-400">{error}</span>}
    </div>
  );
}
