import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTr } from "../i18n/text";
import { formatMemoryReading } from "../utils/memoryLimit";
import type { UsageConfig, UsageStore } from "../utils/usageData";

export interface UsageRow {
  configId: string;
  config: UsageConfig;
  placeId: number;
  samples: number;
  /** Averages per window. */
  ramMb: number;
  commitMb: number;
  /** Threads of CPU. */
  cpuThreads: number;
  vramMb: number | null;
}

/** Sums the hourly buckets per setting × game, averages per reading. Pure. */
export function summarizeUsage(store: UsageStore): UsageRow[] {
  const groups = new Map<string, { configId: string; placeId: number; n: number; ram: number; commit: number; cpu: number; vram: number; vramN: number }>();
  for (const b of store.buckets ?? []) {
    const key = `${b.c}|${b.p}`;
    const g = groups.get(key) ?? { configId: b.c, placeId: b.p, n: 0, ram: 0, commit: 0, cpu: 0, vram: 0, vramN: 0 };
    g.n += b.n;
    g.ram += b.ram;
    g.commit += b.commit;
    g.cpu += b.cpu;
    g.vram += b.vram;
    g.vramN += b.vramN;
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.n > 0 && store.configs?.[g.configId])
    .map((g) => ({
      configId: g.configId,
      config: store.configs[g.configId],
      placeId: g.placeId,
      samples: g.n,
      ramMb: g.ram / g.n,
      commitMb: g.commit / g.n,
      cpuThreads: g.cpu / g.n / 1000,
      vramMb: g.vramN > 0 ? g.vram / g.vramN : null,
    }))
    .sort((a, b) => b.samples - a.samples);
}

function configLabel(c: UsageConfig): string {
  const parts = [
    c.fps ? `${c.fps} FPS` : "FPS: Roblox",
    c.graphics === null ? "GFX: Roblox" : c.graphics === 0 ? "GFX: auto" : `GFX ${c.graphics}`,
    c.window ? `${c.window[0]}×${c.window[1]}` : null,
    c.fastFlagCount > 0 ? `${c.fastFlagCount} FastFlags` : null,
    c.memoryLimitMb ? `RAM ≤ ${c.memoryLimitMb} MB` : null,
    c.cpu ? `CPU ${c.cpu}` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

/**
 * Alt ID Manager: Easy setup › Usage report. What each Roblox window really
 * used on this PC, per setting and per game (Settings › Privacy › "Record
 * usage of Roblox windows" has to be on to collect it).
 */
export function ForkUsageReportTab(_props: { logicalThreads?: number }) {
  const t = useTr();
  const [rows, setRows] = useState<UsageRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void invoke<UsageStore>("get_usage_data").then(
      (store) => setRows(summarizeUsage(store)),
      (e) => setError(String(e))
    );
  }, []);

  if (error) return <p className="text-red-400 text-[12.5px]">{error}</p>;
  if (rows === null) return <p className="theme-muted text-[12.5px]">{t("Checking...")}</p>;
  if (rows.length === 0) {
    return <p className="theme-muted text-[12.5px]" data-testid="fork-usage-empty">{t("Record usage of Roblox windows")}: {t("Off")}</p>;
  }
  return (
    <div className="overflow-x-auto" data-testid="fork-usage-report">
      <table className="w-full text-[12px]">
        <thead>
          <tr className="text-start theme-muted">
            <th className="text-start py-1 pe-3">{t("Settings")}</th>
            <th className="text-start py-1 pe-3">Place</th>
            <th className="text-end py-1 pe-3">{t("Memory")}</th>
            <th className="text-end py-1 pe-3">Commit</th>
            <th className="text-end py-1 pe-3">CPU</th>
            <th className="text-end py-1">{t("Hours")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.configId}-${r.placeId}`} className="border-t theme-border">
              <td className="py-1 pe-3">{configLabel(r.config)}</td>
              <td className="py-1 pe-3 tabular-nums">{r.placeId || "—"}</td>
              <td className="py-1 pe-3 text-end tabular-nums">{formatMemoryReading(r.ramMb)}</td>
              <td className="py-1 pe-3 text-end tabular-nums">{formatMemoryReading(r.commitMb)}</td>
              <td className="py-1 pe-3 text-end tabular-nums">{r.cpuThreads.toFixed(2)}</td>
              <td className="py-1 text-end tabular-nums">{((r.samples * 30) / 3600).toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
