import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { Toggle } from "../components/ui/Toggle";
import { type UseSettingsReturn } from "../hooks/useSettings";

/**
 * Alt ID Manager: Settings › Privacy › "Hide Alt ID Manager from recordings and
 * streams". The backend saves `General.HideFromCapture` and applies it to the
 * app's windows right away (commands/fork_extras.rs).
 */
export function ForkHideFromCapture({ s }: { s: UseSettingsReturn }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const on = s.getBool("General", "HideFromCapture");

  async function change(hide: boolean) {
    setSaving(true);
    setError(null);
    try {
      await invoke("fork_set_hide_from_capture", { hide });
      await s.load();
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Toggle
        label="Hide Alt ID Manager from recordings and streams"
        description="OBS, Discord and screenshots show nothing where Alt ID Manager and the overlay are; you still see them on your screen. The Live window and Roblox are not affected."
        checked={on}
        disabled={saving}
        onChange={(v) => void change(v)}
      />
      {error && (
        <p role="alert" className="text-[12px] text-red-400">
          {error}
        </p>
      )}
    </>
  );
}
