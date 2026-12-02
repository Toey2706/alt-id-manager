import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTr } from "../../../i18n/text";
import { useStore } from "../../../store";
import { Select } from "../../ui/Select";
import type { VersionEntry } from "../../settings/versions/versionsShared";

/** `General.BottingRobloxVersion`: empty = each account's own version (or the default). */
export const REJOIN_VERSION_SETTING = { section: "General", key: "BottingRobloxVersion" } as const;

export function versionLabel(entry: VersionEntry): string {
  if (entry.userLabel) return entry.userLabel;
  if (entry.displayVersion) return `${entry.channel} · ${entry.displayVersion}`;
  return `${entry.channel} · ${entry.versionHash.replace(/^version-/, "").slice(0, 8)}`;
}

/**
 * Alt ID Manager: which Roblox version Auto Rejoin opens (commands/botting.rs,
 * `botting_wanted_version`). Only builds installed from Versions are offered.
 * An outdated build still falls back to the current Roblox, as before.
 */
export function RejoinVersionRow() {
  const t = useTr();
  const store = useStore();
  const [installed, setInstalled] = useState<VersionEntry[]>([]);
  const value = store.settings?.[REJOIN_VERSION_SETTING.section]?.[REJOIN_VERSION_SETTING.key] ?? "";

  useEffect(() => {
    let alive = true;
    invoke<VersionEntry[]>("versions_list_installed")
      .then((list) => {
        if (alive) setInstalled(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const options = [
    { value: "", label: t("Use default") },
    ...installed.map((e) => ({ value: `${e.channel}:${e.versionHash}`, label: versionLabel(e) })),
  ];
  // A saved version that was uninstalled still shows, so the choice is visible.
  if (value && !options.some((o) => o.value === value)) options.push({ value, label: value });

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2" data-testid="rejoin-version" data-tour="afk-rejoin-version">
      <span className="text-[12.5px]">{t("Roblox Versions")}</span>
      <Select
        ariaLabel={t("Roblox Versions")}
        value={value}
        options={options}
        onChange={(v) => void store.updateSetting(REJOIN_VERSION_SETTING.section, REJOIN_VERSION_SETTING.key, v)}
      />
    </div>
  );
}
