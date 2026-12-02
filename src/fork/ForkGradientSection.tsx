import type React from "react";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Plus, Shuffle, X } from "lucide-react";
import { useTr } from "../i18n/text";
import { Button } from "../components/ui/Button";
import { applyGradient, DEFAULT_GRADIENT, gradientStops, parseGradient, surpriseGradient, type ForkGradient } from "./forkGradient";

/** Reads the saved gradient once and paints it (App start). */
export async function loadAndApplyGradient(): Promise<void> {
  try {
    applyGradient(parseGradient(await invoke<string | null>("get_custom_gradient")));
  } catch {
    // No gradient: the theme as it is.
  }
}

/**
 * Alt ID Manager: Theme › Background gradient. 2 to 4 colors, the direction
 * and the intensity, or Surprise me. Shows on the page while editing; Save
 * keeps it (RAMTheme.ini).
 */
export function ForkGradientSection() {
  const t = useTr();
  const [saved, setSaved] = useState<ForkGradient>(DEFAULT_GRADIENT);
  const [draft, setDraft] = useState<ForkGradient>(DEFAULT_GRADIENT);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void invoke<string | null>("get_custom_gradient").then(
      (raw) => {
        const g = parseGradient(raw);
        setSaved(g);
        setDraft(g);
      },
      () => {}
    );
    // Leaving without saving: the saved gradient comes back.
    return () => {
      void loadAndApplyGradient();
    };
  }, []);

  useEffect(() => {
    applyGradient(draft);
  }, [draft]);

  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const set = (patch: Partial<ForkGradient>) => setDraft((d) => ({ ...d, ...patch }));

  async function save() {
    setError(null);
    try {
      await invoke("set_custom_gradient", { gradient: JSON.stringify(draft) });
      setSaved(draft);
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <section className="th-section" aria-labelledby="theme-gradient-heading" data-testid="fork-gradient-section">
      <div className="th-section-head">
        <h2 id="theme-gradient-heading" className="th-heading">
          {t("Background gradient")}
        </h2>
      </div>
      <div className="flex flex-col gap-2 text-[12.5px]">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          {t("Custom gradient")}
        </label>
        <div
          className="cg-sample h-10 rounded-lg border theme-border"
          aria-hidden="true"
          style={
            {
              "--cg-sample-angle": `${draft.angle}deg`,
              "--cg-sample-stops": gradientStops(draft, 100),
              background: "var(--cg-sample)",
            } as React.CSSProperties
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          {draft.colors.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              <input
                type="color"
                aria-label={`${t("Color")} ${i + 1}`}
                value={c}
                onChange={(e) => set({ colors: draft.colors.map((x, j) => (j === i ? e.target.value : x)) })}
              />
              {draft.colors.length > 2 && (
                <button
                  type="button"
                  aria-label={`${t("Remove")} ${i + 1}`}
                  onClick={() => set({ colors: draft.colors.filter((_, j) => j !== i) })}
                >
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
          {draft.colors.length < 4 && (
            <button
              type="button"
              aria-label={t("Add")}
              onClick={() => set({ colors: [...draft.colors, draft.colors[draft.colors.length - 1]] })}
            >
              <Plus size={14} />
            </button>
          )}
        </div>
        <label className="flex items-center gap-2">
          <span className="w-24">{t("Direction")}</span>
          <input type="range" min={0} max={359} value={draft.angle} onChange={(e) => set({ angle: Number(e.target.value) })} />
          <span className="tabular-nums">{draft.angle}°</span>
        </label>
        <label className="flex items-center gap-2">
          <span className="w-24">{t("Intensity")}</span>
          <input
            type="range"
            min={10}
            max={100}
            value={draft.intensity}
            onChange={(e) => set({ intensity: Number(e.target.value) })}
          />
          <span className="tabular-nums">{draft.intensity}%</span>
        </label>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setDraft(surpriseGradient())}>
            <Shuffle size={13} aria-hidden="true" />
            {t("Surprise me")}
          </Button>
          <Button size="sm" variant="tinted" disabled={!dirty} onClick={() => void save()}>
            {t("Save")}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-red-400">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
