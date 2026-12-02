import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Play, X } from "lucide-react";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { useJoinOnlineWarning } from "../hooks/useJoinOnlineWarning";
import { useGridMonitors } from "../components/window-management/WindowGridSection";
import { arrangeWindowsNow, gridSelection, parseGap } from "../components/window-management/arrange";
import type { LaunchPresetView } from "../types";

/**
 * Alt ID Manager: Presets › Launch (commands/fork_presets.rs, `launch_preset`).
 * Same flow as the tray: the online-account check first, then the normal
 * launch queue; with "Arrange the windows in a grid when done" the grid runs
 * after the queue.
 */
export function ForkPresetLaunchButton({
  preset,
  present,
  onLaunched,
}: {
  preset: LaunchPresetView;
  present: number[];
  onLaunched: () => void;
}) {
  const t = useTr();
  const store = useStore();
  const confirmJoinOnline = useJoinOnlineWarning();
  const monitors = useGridMonitors();
  const [busy, setBusy] = useState(false);

  async function launch() {
    if (busy || present.length === 0) return;
    if (!(await confirmJoinOnline(present))) return;
    setBusy(true);
    try {
      const attempt = await store.launchPreset(preset);
      if (attempt === "started") {
        store.addToast(t("Preset {{name}} launched", { name: preset.name }), "success");
        if (preset.arrangeGrid) {
          const selected = gridSelection(
            monitors.map((m) => m.index),
            store.settings?.General?.GridMonitors
          );
          await arrangeWindowsNow(store, [...selected], parseGap(store.settings?.General?.GridGap));
        }
        onLaunched();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      data-testid="preset-launch"
      onClick={() => void launch()}
      disabled={busy || present.length === 0}
      style={{ width: "auto" }}
      className="sidebar-btn theme-btn flex items-center gap-1.5 px-3 disabled:opacity-50"
    >
      <Play size={12} strokeWidth={2} />
      {busy ? t("Launching...") : t("Launch")}
    </button>
  );
}

/** The windows the preset's last run left open, with "Close them". */
export function ForkPresetOpenWindowsRow({
  preset,
  onChanged,
}: {
  preset: LaunchPresetView;
  present?: number[];
  onChanged: () => void;
}) {
  const t = useTr();
  const [busy, setBusy] = useState(false);
  if (!preset.openClients) return null;
  return (
    <div className="mt-2 flex items-center justify-between gap-2 text-[12px] theme-muted" data-testid="preset-open-windows">
      <span>
        {preset.openClients === 1 ? t("1 account") : t("{{count}} accounts", { count: preset.openClients })} · {t("In game")}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void invoke("close_preset_windows", { id: preset.id }).finally(() => {
            setBusy(false);
            onChanged();
          });
        }}
        className="sidebar-btn-sm flex items-center gap-1 !px-2"
      >
        <X size={12} aria-hidden="true" />
        {t("Close them")}
      </button>
    </div>
  );
}
