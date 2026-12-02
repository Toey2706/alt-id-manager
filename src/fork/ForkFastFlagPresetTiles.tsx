import { Plus } from "lucide-react";
import { useTr } from "../i18n/text";
import { Button } from "../components/ui/Button";
import { FastFlagPresetTiles } from "../components/settings/optimization/FastFlagPresetTiles";
import { optimizationKey, type OptimizationProfileId } from "../components/settings/optimization/profileKeys";
import { FAST_FLAG_CONTROLS, writeControl, type FastFlagPresetCard } from "../utils/fastFlagPresets";
import type { UseSettingsReturn } from "../hooks/useSettings";

/**
 * Alt ID Manager: what each ready-made profile sets, as choices of the
 * per-flag menus below it (`FAST_FLAG_CONTROLS`). Every key is on Roblox's
 * allowlist, so nothing here is dropped at launch.
 */
export const FORK_FASTFLAG_PRESETS: Record<FastFlagPresetCard["id"], Array<[string, string]>> = {
  nuke: [
    ["textures", "lowest"],
    ["msaa", "off"],
    ["quality", "1"],
    ["models", "lowest"],
    ["grass", "off"],
    ["lighting", "paused"],
    ["sky", "gray"],
  ],
  fps: [
    ["msaa", "off"],
    ["grass", "off"],
    ["lighting", "paused"],
  ],
  memory: [
    ["textures", "lowest"],
    ["msaa", "off"],
  ],
};

/** The profile's FastFlags JSON with a ready-made profile added on top. */
export function applyFastFlagPreset(json: string, id: FastFlagPresetCard["id"]): string {
  let next = json;
  for (const [controlId, optionId] of FORK_FASTFLAG_PRESETS[id]) {
    const control = FAST_FLAG_CONTROLS.find((c) => c.id === controlId);
    if (control) next = writeControl(next, control, optionId);
  }
  return next;
}

export function ForkFastFlagPresetTiles({
  s,
  profile,
  fastFlagsJson,
  disabled,
}: {
  s: UseSettingsReturn;
  profile: OptimizationProfileId;
  fastFlagsJson: string;
  fastFlagsEnabled?: boolean;
  disabled?: boolean;
}) {
  const t = useTr();
  return (
    <FastFlagPresetTiles
      action={(card) => (
        <Button
          size="sm"
          iconOnly
          variant="secondary"
          disabled={disabled}
          aria-label={`+ ${t(card.name)}`}
          title={t(card.name)}
          onClick={() => {
            s.set("Optimization", optimizationKey(profile, "FastFlagsJson"), applyFastFlagPreset(fastFlagsJson, card.id));
            s.setBool("Optimization", optimizationKey(profile, "EnableFastFlags"), true);
          }}
        >
          <Plus size={13} strokeWidth={2.2} />
        </Button>
      )}
    />
  );
}
