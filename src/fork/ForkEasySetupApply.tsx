import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { Button } from "../components/ui/Button";
import { manualMultiAltChanges, proChanges } from "../components/easy-setup/setupChanges";
import type { EasySetupApply } from "../components/easy-setup/useEasySetupApply";
import { freeSetupWrites, type SettingWrite, type SetupInput, type SetupPlan, type StandardPreference } from "../utils/easySetup";
import type { FieldWrite } from "../utils/easySetupUndo";
import { applyFastFlagPreset } from "./ForkFastFlagPresetTiles";

/**
 * "Find my maximum" without MultiAlt's server data: the most accounts the
 * regular planner says fit comfortably (binary search, the plan only gets
 * heavier with more accounts).
 */
export function forkFindMaxSetup(
  recommend: (input: SetupInput & { preference: StandardPreference }) => SetupPlan,
  input: Omit<SetupInput, "accounts">,
  maxAccounts: number
): SetupPlan {
  const preference: StandardPreference = input.preference === "extreme" ? "most" : (input.preference as StandardPreference);
  const planFor = (accounts: number) => recommend({ ...input, accounts, preference });
  let lo = 1;
  let hi = maxAccounts;
  let best = planFor(1);
  if (!best.fits) return best;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const plan = planFor(mid);
    if (plan.fits) {
      best = plan;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/** Everything the plan changes, as settings and account fields (undo keeps the "before"). */
export function forkSetupWrites(
  plan: SetupPlan,
  mainUserId: number | null,
  fastFlags: boolean,
  currentFastFlagsJson: string
): { settings: SettingWrite[]; fields: FieldWrite[] } {
  const settings: SettingWrite[] = [
    ...freeSetupWrites(plan),
    { section: "General", key: "UnlockFPS", value: "true" },
    { section: "General", key: "MaxFPSValue", value: String(plan.tier.fps) },
    { section: "General", key: "OverrideClientGraphics", value: "true" },
    { section: "General", key: "ClientGraphicsLevel", value: String(plan.tier.graphicsLevel) },
  ];
  if (plan.memoryLimitMb !== null) {
    settings.push({ section: "Optimization", key: "MemoryLimit", value: String(plan.memoryLimitMb) });
  }
  if (plan.freeBackgroundMemory) {
    settings.push({ section: "Optimization", key: "FollowFocus", value: "true" });
  }
  if (fastFlags) {
    settings.push(
      { section: "Optimization", key: "NormalEnableFastFlags", value: "true" },
      { section: "Optimization", key: "NormalFastFlagsJson", value: applyFastFlagPreset(currentFastFlagsJson, "fps") }
    );
  }
  const fields: FieldWrite[] = [];
  if (plan.main && mainUserId !== null) {
    // The main account keeps its quality and gets the CPU first; the alts get
    // a lower priority only when the PC runs out of CPU.
    settings.push({ section: "Optimization", key: "CpuPriorityDefault", value: "below" });
    const own = (key: string, value: string | null) => fields.push({ userId: mainUserId, key, value });
    own("ClientOverridesEnabled", "true");
    own("ClientOverrideMaxFPS", String(plan.main.fps));
    own("ClientOverrideGraphics", "auto");
    own("ClientOverrideWindowWidth", String(plan.main.window.width));
    own("ClientOverrideWindowHeight", String(plan.main.window.height));
    own("MemoryLimit", "0");
    own("CpuPriority", "normal");
  }
  return { settings, fields };
}

/**
 * Alt ID Manager: Easy setup › Apply optimizations. Applies the whole plan in
 * one click (settings, and the main account's own exceptions) through the
 * same applier the page already has; Undo puts back what it changed.
 */
export function ForkEasySetupApply({
  plan,
  mainUserId,
  mainName,
  applier,
  fastFlags,
  lang,
}: {
  plan: SetupPlan;
  mainUserId: number | null;
  mainName: string | null;
  applier: EasySetupApply;
  fastFlags: boolean;
  lang: string;
}) {
  const t = useTr();
  const store = useStore();
  const rows = [
    ...manualMultiAltChanges(plan, t).filter((r) => r.id !== "fps" && r.id !== "graphics"),
    ...proChanges(plan, t, lang, mainName),
  ];

  function apply() {
    const json = store.settings?.Optimization?.NormalFastFlagsJson ?? "";
    const { settings, fields } = forkSetupWrites(plan, mainUserId, fastFlags, json);
    void applier.apply(settings, fields);
  }

  return (
    <section className="es-card" data-testid="fork-easy-setup-apply">
      <h2 className="es-card-title">{t("Apply optimizations")}</h2>
      <ul className="flex flex-col gap-1.5 text-[12.5px] my-2">
        {rows.map((row) => (
          <li key={row.id}>
            <strong>{row.title}</strong>: {row.value}
            <div className="theme-muted text-[12px]">{row.why}</div>
          </li>
        ))}
        {fastFlags && (
          <li>
            <strong>{t("Performance FastFlags")}</strong>: {t("More FPS")}
          </li>
        )}
      </ul>
      <Button variant="tinted" size="lg" disabled={applier.busy} onClick={apply} data-testid="fork-easy-setup-apply-button">
        {t("Apply optimizations")}
      </Button>
    </section>
  );
}
