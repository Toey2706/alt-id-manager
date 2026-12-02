import { useState } from "react";
import { Cpu, MemoryStick } from "lucide-react";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { ForkChipMenu } from "./ForkChipMenu";
import { Select } from "../components/ui/Select";
import { MEMORY_LIMIT_PRESETS_MB, formatMemoryMb, formatMemoryReading, type MemoryLimitChoice } from "../utils/memoryLimit";
import type { ClientCpu, ClientMemory } from "../types";

/**
 * Alt ID Manager: the per-account memory limit chip of the Session "In game"
 * list. Value `null` = follow the default, `0` = no limit, otherwise MB.
 * The backend (commands/fork_extras.rs) reads `Fields.MemoryLimit` every 2 s.
 */
export function ForkMemoryChip({
  name,
  choice,
  memory,
  disabled,
  onChange,
}: {
  name: string;
  choice: MemoryLimitChoice;
  memory?: ClientMemory;
  disabled?: boolean;
  onChange: (value: number | null) => void;
}) {
  const t = useTr();
  const reading = memory?.memoryMb != null ? formatMemoryReading(memory.memoryMb) : null;
  const limit = choice.effectiveMb > 0 ? formatMemoryMb(choice.effectiveMb) : null;
  const defaultLabel = choice.defaultMb > 0 ? formatMemoryMb(choice.defaultMb) : t("No limit");
  const options = [
    { value: "default", label: `${t("Use default")} (${defaultLabel})`, checked: choice.own === null },
    { value: "0", label: t("No limit"), checked: choice.own === 0 },
    ...MEMORY_LIMIT_PRESETS_MB.map((mb, i) => ({
      value: String(mb),
      label: formatMemoryMb(mb),
      checked: choice.own === mb,
      separated: i === 0,
    })),
  ];
  return (
    <ForkChipMenu
      ariaLabel={t("Memory limit for {{name}}", { name })}
      menuLabel={t("Memory limit")}
      options={options}
      disabled={disabled}
      testId="memory-chip"
      onSelect={(v) => onChange(v === "default" ? null : Number(v))}
    >
      <MemoryStick size={12} strokeWidth={1.6} aria-hidden="true" className={memory?.over ? "text-amber-400" : undefined} />
      <span>
        {reading ?? "—"}
        {limit ? ` / ${limit}` : ""}
      </span>
    </ForkChipMenu>
  );
}

const PRIORITIES = [
  { value: "normal", label: "Normal" },
  { value: "below", label: "Below Normal" },
  { value: "low", label: "Low" },
];
const CAPS = [50, 25, 10, 5];

/** Account fields the CPU chip writes (read by commands/fork_extras.rs). */
export const CPU_PRIORITY_FIELD = "CpuPriority";
export const CPU_CAP_FIELD = "CpuCap";

/**
 * Alt ID Manager: per-account CPU priority and CPU cap (percent of the whole
 * PC). Empty field = follow Settings › Optimization.
 */
export function ForkCpuChip({ userId, name, cpu }: { userId: number; name: string; cpu?: ClientCpu }) {
  const t = useTr();
  const store = useStore();
  const [saving, setSaving] = useState(false);
  const account = store.accounts.find((a) => a.UserID === userId);
  if (!account) return null;
  const fields = account.Fields ?? {};
  const priority = fields[CPU_PRIORITY_FIELD] ?? "";
  const cap = fields[CPU_CAP_FIELD] ?? "";

  async function save(key: string, value: string | null) {
    if (!account) return;
    const next = { ...(account.Fields ?? {}) };
    if (value === null) delete next[key];
    else next[key] = value;
    setSaving(true);
    try {
      await store.updateAccount({ ...account, Fields: next });
    } finally {
      setSaving(false);
    }
  }

  const options = [
    { value: "p:", label: `${t("CPU priority")}: ${t("Use default")}`, checked: priority === "" },
    ...PRIORITIES.map((p) => ({ value: `p:${p.value}`, label: `${t("CPU priority")}: ${t(p.label)}`, checked: priority === p.value })),
    { value: "c:", label: `${t("CPU limit")}: ${t("Use default")}`, checked: cap === "", separated: true },
    { value: "c:0", label: `${t("CPU limit")}: ${t("No limit")}`, checked: cap === "0" },
    ...CAPS.map((c) => ({ value: `c:${c}`, label: `${t("CPU limit")}: ${c}%`, checked: cap === String(c) })),
  ];
  const shown = [
    priority ? t(PRIORITIES.find((p) => p.value === priority)?.label ?? "Normal") : null,
    cap && cap !== "0" ? `${cap}%` : null,
  ].filter(Boolean);
  return (
    <ForkChipMenu
      ariaLabel={t("CPU for {{name}}", { name })}
      menuLabel={t("CPU control")}
      options={options}
      disabled={saving}
      testId="cpu-chip"
      onSelect={(v) => {
        const [kind, value] = [v.slice(0, 2), v.slice(2)];
        void save(kind === "p:" ? CPU_PRIORITY_FIELD : CPU_CAP_FIELD, value === "" ? null : value);
      }}
    >
      <Cpu size={12} strokeWidth={1.6} aria-hidden="true" className={cpu?.failed ? "text-red-400" : undefined} />
      <span>{shown.length ? shown.join(" · ") : "CPU"}</span>
    </ForkChipMenu>
  );
}

/**
 * Alt ID Manager: the defaults for every client the app opens (memory limit,
 * closing over it, CPU priority and CPU limit). An account's own choice on
 * its Session row wins. Applies within 2 seconds, without relaunching.
 */
export function ForkResourceDefaults() {
  const t = useTr();
  const store = useStore();
  const get = (key: string, fallback = "") => store.settings?.Optimization?.[key] ?? fallback;
  const set = (key: string, value: string) => void store.updateSetting("Optimization", key, value);
  const memory = get("MemoryLimit", "0") || "0";
  const closeOver = get("CloseOverMemoryLimit") === "true";
  const row = "flex flex-wrap items-center justify-between gap-2 py-1 text-[12px]";
  return (
    <div data-testid="fork-resource-defaults" className="flex flex-col gap-1">
      <label className={row}>
        <span>{t("Free memory from the windows you're not using")}</span>
        <input
          type="checkbox"
          checked={get("FollowFocus") === "true"}
          onChange={(e) => set("FollowFocus", e.target.checked ? "true" : "false")}
          aria-label={t("Free memory from the windows you're not using")}
        />
      </label>
      <p className="text-[11.5px] theme-muted">
        {t(
          "When you leave a Roblox window, it gives back to Windows the memory it isn't using. Every window keeps running normally. Only windows opened by Alt ID Manager; a new one gets 35 s to load first."
        )}
      </p>
      <label className={row}>
        <span>{t("Mute the Roblox windows you're not using")}</span>
        <input
          type="checkbox"
          checked={get("MuteBackgroundClients") === "true"}
          onChange={(e) => set("MuteBackgroundClients", e.target.checked ? "true" : "false")}
          aria-label={t("Mute the Roblox windows you're not using")}
        />
      </label>
      <p className="text-[11.5px] theme-muted">
        {t("Only the window you're playing makes sound. Only windows opened by Alt ID Manager; turning this off unmutes them.")}
      </p>
      <label className={row}>
        <span>{t("Restart clients that leak memory")}</span>
        <input
          type="checkbox"
          checked={get("RestartOnMemoryGrowth") === "true"}
          onChange={(e) => set("RestartOnMemoryGrowth", e.target.checked ? "true" : "false")}
          aria-label={t("Restart clients that leak memory")}
        />
      </label>
      <p className="text-[11.5px] theme-muted">
        {t(
          "When a client's memory grows several times over since it joined the game, Alt ID Manager restarts it and it reconnects to the same server, one client at a time."
        )}{" "}
        {t("Reconnect accounts that drop")}: {t("On")}
      </p>
      <label className={row}>
        <span>{t("Memory limit for every client")}</span>
        <Select
          ariaLabel={t("Memory limit for every client")}
          value={memory}
          onChange={(v) => set("MemoryLimit", v)}
          options={[{ value: "0", label: t("No limit") }, ...MEMORY_LIMIT_PRESETS_MB.map((mb) => ({ value: String(mb), label: formatMemoryMb(mb) }))]}
        />
      </label>
      <p className="text-[11.5px] theme-muted">
        {t(
          "Measured like the Memory column in Task Manager. Above it, Alt ID Manager asks Windows to free the client's memory; after that it stays lower until the game needs it again. It asks again at most every 5 minutes, only if the client climbs back over. 0 = no limit. Each account can have its own on the Session page."
        )}
      </p>
      <label className={row}>
        <span>{t("Close a client that stays over its limit")}</span>
        <input
          type="checkbox"
          checked={closeOver}
          onChange={(e) => set("CloseOverMemoryLimit", e.target.checked ? "true" : "false")}
          aria-label={t("Close a client that stays over its limit")}
        />
      </label>
      <label className={row}>
        <span>{t("CPU priority for every client")}</span>
        <Select
          ariaLabel={t("CPU priority for every client")}
          value={get("CpuPriorityDefault")}
          onChange={(v) => set("CpuPriorityDefault", v)}
          options={[{ value: "", label: t("Default") }, ...PRIORITIES.map((p) => ({ value: p.value, label: t(p.label) }))]}
        />
      </label>
      <label className={row}>
        <span>{t("CPU limit for every client")}</span>
        <Select
          ariaLabel={t("CPU limit for every client")}
          value={get("CpuCapDefault", "0") || "0"}
          onChange={(v) => set("CpuCapDefault", v)}
          options={[{ value: "0", label: t("No limit") }, ...CAPS.map((c) => ({ value: String(c), label: `${c}%` }))]}
        />
      </label>
      <p className="text-[11.5px] theme-muted">
        {t("CPU priority: when the PC runs out of CPU, High clients get it first and Low ones wait. With CPU to spare, nobody slows down.")}
      </p>
    </div>
  );
}
