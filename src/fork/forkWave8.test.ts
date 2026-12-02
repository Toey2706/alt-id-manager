import { describe, expect, it } from "vitest";
import { applyFastFlagPreset } from "./ForkFastFlagPresetTiles";
import { applyGradient, gradientStops, parseGradient, surpriseGradient } from "./forkGradient";
import { forkFindMaxSetup, forkSetupWrites } from "./ForkEasySetupApply";
import { summarizeUsage } from "./ForkUsageReportTab";
import { liveColumns } from "./ForkLive";
import { accountVerdict } from "./ForkAccountStatus";
import { WINDOWS_FASTFLAG_ALLOWLIST } from "../utils/fastFlagPresets";
import type { SetupPlan } from "../utils/easySetup";

describe("ready-made FastFlag profiles", () => {
  it("only write keys Roblox allows and keep the person's other keys", () => {
    const json = applyFastFlagPreset('{"MyKey": 1}', "nuke");
    const flags = JSON.parse(json);
    expect(flags.MyKey).toBe(1);
    for (const key of Object.keys(flags).filter((k) => k !== "MyKey")) {
      expect(WINDOWS_FASTFLAG_ALLOWLIST as readonly string[]).toContain(key);
    }
    expect(flags.FIntDebugForceMSAASamples).toBe("0");
    expect(JSON.parse(applyFastFlagPreset("", "memory")).DFIntTextureQualityOverride).toBe("0");
  });
});

describe("custom gradient", () => {
  it("parses safely and paints the root", () => {
    expect(parseGradient("not json").enabled).toBe(false);
    const g = parseGradient(JSON.stringify({ enabled: true, colors: ["#112233", "#445566", "bad"], angle: 400, intensity: 5 }));
    expect(g.colors).toEqual(["#112233", "#445566"]);
    expect(g.angle).toBe(40);
    expect(g.intensity).toBe(10);
    const root = document.createElement("div");
    applyGradient(g, root);
    expect(root.getAttribute("data-custom-gradient")).toBe("on");
    expect(root.style.getPropertyValue("--cg-angle")).toBe("40deg");
    applyGradient({ ...g, enabled: false }, root);
    expect(root.hasAttribute("data-custom-gradient")).toBe(false);
    expect(gradientStops(g, 50)).toContain("color-mix(in srgb, #112233 50%, transparent) 0%");
    const s = surpriseGradient(() => 0.1);
    expect(s.colors.length).toBe(2);
    expect(s.enabled).toBe(true);
  });
});

describe("Easy setup", () => {
  const plan = (accounts: number, fits: boolean): SetupPlan =>
    ({ accounts, fits, tier: { fps: 20, graphicsLevel: 1, window: { width: 640, height: 360 } } }) as unknown as SetupPlan;

  it("finds the most accounts that still fit", () => {
    const best = forkFindMaxSetup((input) => plan(input.accounts, input.accounts <= 13), { pc: {} as never, preference: "most" }, 50);
    expect(best.accounts).toBe(13);
  });

  it("writes the plan, and keeps the main account out of the cuts", () => {
    const p = {
      ...plan(5, true),
      memoryLimitMb: 1536,
      freeBackgroundMemory: true,
      gridSmallWindows: true,
      multiRoblox: true,
      main: { fps: 60, graphics: "auto", window: { width: 1280, height: 720 } },
    } as unknown as SetupPlan;
    const { settings, fields } = forkSetupWrites(p, 42, true, "");
    const keys = settings.map((w) => `${w.section}.${w.key}=${w.value}`);
    expect(keys).toContain("General.MaxFPSValue=20");
    expect(keys).toContain("Optimization.MemoryLimit=1536");
    expect(keys).toContain("Optimization.FollowFocus=true");
    expect(keys).toContain("Optimization.CpuPriorityDefault=below");
    expect(keys).toContain("Optimization.NormalEnableFastFlags=true");
    expect(fields).toContainEqual({ userId: 42, key: "ClientOverrideMaxFPS", value: "60" });
    expect(fields).toContainEqual({ userId: 42, key: "MemoryLimit", value: "0" });
  });
});

describe("usage report", () => {
  it("averages each setting and game", () => {
    const rows = summarizeUsage({
      v: 1,
      sampleSecs: 30,
      configs: { a: { fps: 30, graphics: 1, window: null, fastFlags: null, fastFlagCount: 0, memoryLimitMb: null, profile: "normal", cpu: null } },
      buckets: [
        { h: 1, c: "a", p: 9, n: 2, ram: 2000, commit: 4000, cpu: 1000, vram: 0, vramN: 0, pids: [] },
        { h: 2, c: "a", p: 9, n: 2, ram: 2400, commit: 4000, cpu: 1000, vram: 0, vramN: 0, pids: [] },
        { h: 2, c: "missing", p: 9, n: 1, ram: 1, commit: 1, cpu: 1, vram: 0, vramN: 0, pids: [] },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].ramMb).toBe(1100);
    expect(rows[0].cpuThreads).toBe(0.5);
  });
});

describe("Live grid", () => {
  it("picks columns that make the biggest 16:9 tiles", () => {
    expect(liveColumns(1, 1600, 900)).toBe(1);
    expect(liveColumns(4, 1600, 900)).toBe(2);
    expect(liveColumns(3, 1920, 400)).toBe(3);
  });
});

describe("account verdict", () => {
  const base = { session: "valid" as const, sessionModerated: false, sessionDetail: null, moderation: null, terms: { kind: "none" as const } };
  it("is good only when every check is", () => {
    expect(accountVerdict(base)).toBe("good");
    expect(accountVerdict({ ...base, session: "invalid" })).toBe("attention");
    expect(accountVerdict({ ...base, terms: { kind: "pending", pending: [] } })).toBe("attention");
    expect(accountVerdict({ ...base, moderation: { state: "banned", until: null, note: null, punishment: null } })).toBe("banned");
    expect(accountVerdict({ ...base, session: "unknown" })).toBe("unknown");
  });
});
