import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { SectionLabel } from "../components/ui/SectionLabel";
import { Button } from "../components/ui/Button";
import { Select } from "../components/ui/Select";
import { Toggle } from "../components/ui/Toggle";
import { NumberField } from "../components/ui/NumberField";

const CORNERS = [
  { value: "top-right", label: "Top right" },
  { value: "top-left", label: "Top left" },
  { value: "bottom-right", label: "Bottom right" },
  { value: "bottom-left", label: "Bottom left" },
];

/**
 * Alt ID Manager: Settings › App › Overlay. Open or close it, the corner, how
 * see-through its background is, and the Ctrl+Shift+O shortcut
 * (commands/fork_overlay.rs).
 */
export function ForkOverlaySettings() {
  const t = useTr();
  const store = useStore();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const overlay = store.settings?.Overlay ?? {};
  const corner = overlay.Corner || "top-right";
  const opacity = Number(overlay.Opacity) || 90;
  const shortcut = (overlay.Shortcut ?? "true") !== "false";

  useEffect(() => {
    void invoke<boolean>("fork_overlay_is_open").then((v) => setOpen(v === true), () => {});
  }, []);

  async function toggle() {
    setError(null);
    try {
      setOpen((await invoke<boolean>("fork_overlay_toggle")) === true);
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <section data-testid="fork-overlay-settings">
      <SectionLabel>Overlay</SectionLabel>
      <p className="set-heading-hint">
        {t(
          "A small panel that stays on top in a corner of the screen: AFK mode, accounts in game, dropped and reconnecting, and recent drops. Close it with its X or the shortcut."
        )}
      </p>
      <div className="flex items-center gap-2 py-1">
        <Button size="sm" variant="secondary" onClick={() => void toggle()}>
          {open ? t("Close overlay") : t("Open overlay")}
        </Button>
        <span className="text-[12px] theme-muted">Ctrl+Shift+O</span>
      </div>
      {error && (
        <p role="alert" className="text-[12px] text-red-400">
          {error}
        </p>
      )}
      <label className="flex flex-wrap items-center justify-between gap-2 py-1 text-[12.5px]">
        <span>{t("Corner")}</span>
        <Select
          ariaLabel={t("Corner")}
          value={corner}
          onChange={(v) => {
            void store.updateSetting("Overlay", "Corner", v).then(() => invoke("fork_overlay_replace"));
          }}
          options={CORNERS.map((c) => ({ value: c.value, label: t(c.label) }))}
        />
      </label>
      <NumberField
        label="Overlay opacity"
        value={opacity}
        min={30}
        max={100}
        suffix="%"
        onChange={(v) => void store.updateSetting("Overlay", "Opacity", String(Math.min(100, Math.max(30, Math.round(v)))))}
      />
      <Toggle
        label="Keyboard shortcut"
        description="Ctrl+Shift+O"
        checked={shortcut}
        onChange={(v) => {
          void invoke("fork_overlay_set_shortcut", { on: v }).then(() => store.updateSetting("Overlay", "Shortcut", v ? "true" : "false"));
        }}
      />
    </section>
  );
}
