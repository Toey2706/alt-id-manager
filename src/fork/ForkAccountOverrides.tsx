import { useEffect, useState } from "react";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { SidebarSection } from "../components/accounts/SidebarSection";
import { Select } from "../components/ui/Select";
import {
  readAccountLaunchOverrides,
  writeAccountLaunchOverrides,
  type Account,
  type AccountLaunchOverrides,
} from "../types";

/**
 * Alt ID Manager: per-account launch exceptions (FPS, volume, graphics, screen,
 * window size, start minimized, FastFlags). Saved in `Account.Fields` with the
 * same keys the backend reads (`parse_account_client_overrides`); empty =
 * follow the global setting. Applies the next time this account opens.
 */
export function ForkAccountOverrides({ account }: { account: Account }) {
  const t = useTr();
  const store = useStore();
  const [draft, setDraft] = useState<AccountLaunchOverrides>(() => readAccountLaunchOverrides(account.Fields));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(readAccountLaunchOverrides(account.Fields));
    setError(null);
  }, [account.UserID, account.Fields]);

  const saved = readAccountLaunchOverrides(account.Fields);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const set = (patch: Partial<AccountLaunchOverrides>) => setDraft((d) => ({ ...d, ...patch }));

  async function save(next = draft) {
    if (next.fastFlagsMode === "custom" && next.fastFlags.trim()) {
      try {
        const parsed = JSON.parse(next.fastFlags);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      } catch {
        setError("FastFlags: JSON { }");
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      await store.updateAccount({ ...account, Fields: writeAccountLaunchOverrides(account.Fields, next) });
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  const row = "flex items-center justify-between gap-2 text-[12px] py-0.5";
  const input = "sidebar-input w-[92px] text-end tabular-nums";
  const digits = (v: string) => v.replace(/[^0-9]/g, "");

  return (
    <SidebarSection title="Launch Exceptions">
      <div data-testid="fork-account-overrides" className="flex flex-col gap-1">
        <label className={row}>
          <span>{t("Use exceptions for this account")}</span>
          <input
            type="checkbox"
            checked={draft.enabled}
            disabled={saving}
            onChange={(e) => {
              const next = { ...draft, enabled: e.target.checked };
              setDraft(next);
              void save(next);
            }}
          />
        </label>
        {draft.enabled && (
          <>
            <label className={row}>
              <span>{t("Max FPS")}</span>
              <input className={input} inputMode="numeric" value={draft.maxFps} onChange={(e) => set({ maxFps: digits(e.target.value) })} />
            </label>
            <label className={row}>
              <span>{t("Volume")} (0–10)</span>
              <input
                className={input}
                inputMode="decimal"
                value={draft.volume}
                onChange={(e) => set({ volume: e.target.value.replace(/[^0-9.]/g, "") })}
              />
            </label>
            <div className={row}>
              <span>{t("Graphics quality")}</span>
              <Select
                ariaLabel={t("Graphics quality")}
                value={draft.graphics}
                onChange={(v) => set({ graphics: v })}
                options={[
                  { value: "", label: t("Global") },
                  { value: "auto", label: t("Automatic") },
                  ...Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
                ]}
              />
            </div>
            <div className={row}>
              <span>{t("Screen")}</span>
              <Select
                ariaLabel={t("Screen")}
                value={draft.fullscreen}
                onChange={(v) => set({ fullscreen: v })}
                options={[
                  { value: "", label: t("Global") },
                  { value: "false", label: t("Windowed") },
                  { value: "maximized", label: t("Maximized window") },
                  { value: "true", label: t("Fullscreen") },
                ]}
              />
            </div>
            {draft.fullscreen !== "true" && draft.fullscreen !== "maximized" && (
              <div className={row}>
                <span>{t("Window size")}</span>
                <span className="flex items-center gap-1">
                  <input
                    className="sidebar-input w-[60px] text-end tabular-nums"
                    aria-label={`${t("Window size")} W`}
                    inputMode="numeric"
                    value={draft.windowWidth}
                    onChange={(e) => set({ windowWidth: digits(e.target.value) })}
                  />
                  ×
                  <input
                    className="sidebar-input w-[60px] text-end tabular-nums"
                    aria-label={`${t("Window size")} H`}
                    inputMode="numeric"
                    value={draft.windowHeight}
                    onChange={(e) => set({ windowHeight: digits(e.target.value) })}
                  />
                </span>
              </div>
            )}
            <div className={row}>
              <span>{t("Open Roblox minimized")}</span>
              <Select
                ariaLabel={t("Open Roblox minimized")}
                value={draft.startMinimized}
                onChange={(v) => set({ startMinimized: v })}
                options={[
                  { value: "", label: t("Global") },
                  { value: "true", label: t("On") },
                  { value: "false", label: t("Off") },
                ]}
              />
            </div>
            <div className={row}>
              <span>{t("FastFlags")}</span>
              <Select
                ariaLabel={t("FastFlags")}
                value={draft.fastFlagsMode}
                onChange={(v) => set({ fastFlagsMode: v as AccountLaunchOverrides["fastFlagsMode"] })}
                options={[
                  { value: "", label: t("Global") },
                  { value: "off", label: t("Off") },
                  { value: "custom", label: t("Custom") },
                ]}
              />
            </div>
            {draft.fastFlagsMode === "custom" && (
              <textarea
                aria-label={t("FastFlags")}
                className="sidebar-input font-mono text-[11px] min-h-[70px]"
                placeholder={'{"DFIntTaskSchedulerTargetFps": 30}'}
                value={draft.fastFlags}
                onChange={(e) => set({ fastFlags: e.target.value })}
              />
            )}
            {error && (
              <p role="alert" className="text-[11.5px] text-red-400">
                {error}
              </p>
            )}
            <button
              type="button"
              className="sidebar-btn-sm self-end !px-3"
              disabled={!dirty || saving}
              onClick={() => void save()}
            >
              {t("Save")}
            </button>
          </>
        )}
      </div>
    </SidebarSection>
  );
}
