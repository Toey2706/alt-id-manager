/**
 * Alt ID Manager: the custom background gradient (Theme › Background
 * gradient). Saved by the backend as a one-line JSON object
 * (`set_custom_gradient`, RAMTheme.ini `CustomGradient`); shown through the
 * CSS hook `:root[data-custom-gradient="on"]` (index.css), which repaints the
 * `--aurora` and `--nav-aurora` layers.
 */
export interface ForkGradient {
  enabled: boolean;
  /** 2 to 4 colors, `#rrggbb`. */
  colors: string[];
  /** Direction, degrees. */
  angle: number;
  /** 10 to 100: how strong the colors show over the theme. */
  intensity: number;
}

export const DEFAULT_GRADIENT: ForkGradient = {
  enabled: false,
  colors: ["#5865f2", "#7c4ff0"],
  angle: 135,
  intensity: 50,
};

const HEX = /^#[0-9a-f]{6}$/i;

export function parseGradient(raw: string | null | undefined): ForkGradient {
  try {
    const v = JSON.parse(raw ?? "");
    const colors = Array.isArray(v?.colors) ? v.colors.filter((c: unknown) => typeof c === "string" && HEX.test(c)).slice(0, 4) : [];
    return {
      enabled: v?.enabled === true,
      colors: colors.length >= 2 ? colors : DEFAULT_GRADIENT.colors,
      angle: Number.isFinite(v?.angle) ? ((Math.round(v.angle) % 360) + 360) % 360 : DEFAULT_GRADIENT.angle,
      intensity: Number.isFinite(v?.intensity) ? Math.min(100, Math.max(10, Math.round(v.intensity))) : DEFAULT_GRADIENT.intensity,
    };
  } catch {
    return DEFAULT_GRADIENT;
  }
}

/** The color stops at a given strength, as `color-mix` so any theme shows through. */
export function gradientStops(g: ForkGradient, strength: number): string {
  const pct = Math.round(Math.min(100, Math.max(0, strength)));
  const n = g.colors.length;
  return g.colors
    .map((c, i) => `color-mix(in srgb, ${c} ${pct}%, transparent) ${Math.round((i / Math.max(1, n - 1)) * 100)}%`)
    .join(", ");
}

/** Paints the gradient on the page (or takes it off). */
export function applyGradient(g: ForkGradient, root: HTMLElement = document.documentElement) {
  if (!g.enabled) {
    root.removeAttribute("data-custom-gradient");
    return;
  }
  root.setAttribute("data-custom-gradient", "on");
  root.style.setProperty("--cg-angle", `${g.angle}deg`);
  // The page a little softer than the sidebar, both scaled by the intensity.
  root.style.setProperty("--cg-page-stops", gradientStops(g, g.intensity * 0.35));
  root.style.setProperty("--cg-nav-stops", gradientStops(g, g.intensity * 0.5));
}

/** "Surprise me": 2-3 colors spread around the hue wheel, mid saturation. */
export function surpriseGradient(random: () => number = Math.random): ForkGradient {
  const count = random() < 0.5 ? 2 : 3;
  const start = Math.floor(random() * 360);
  const step = 40 + Math.floor(random() * 60);
  const colors = Array.from({ length: count }, (_, i) => hslToHex((start + i * step) % 360, 70, 58));
  return { enabled: true, colors, angle: [90, 120, 135, 160, 200][Math.floor(random() * 5)], intensity: 55 };
}

function hslToHex(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
