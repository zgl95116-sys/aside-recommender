// Theme tokens + scene-color helpers, shared across Rail/Preview/Panel.
// Scenes in production don't carry a hue field, so we derive one stably
// from sceneId via a simple hash. Vivid vs muted differ only in chroma.

export type Theme = "dark" | "light";
export type SceneMode = "vivid" | "muted";
export type Density = "compact" | "standard" | "roomy";

export function railTheme(theme: Theme) {
  if (theme === "light") {
    return {
      // FULLY OPAQUE — user explicitly asked for no transparent backgrounds
      // because text behind panels was unreadable. backdropFilter blur is no
      // longer required (and we drop it in the components too).
      surface: "#fcfbf8",
      surfaceSolid: "#fcfbf8",
      border: "rgba(0,0,0,0.10)",
      borderHi: "rgba(0,0,0,0.20)",
      fg: "#1c1d22",
      fg2: "rgba(28,29,34,0.68)",
      fg3: "rgba(28,29,34,0.46)",
      tileBg: "rgba(0,0,0,0.05)",
      shadow:
        "0 14px 34px -24px rgba(0,0,0,0.28), 0 1px 2px rgba(0,0,0,0.06)",
      panelBg: "rgba(0,0,0,0.025)",
      whyBg: "rgba(0,0,0,0.045)",
      footerBg: "rgba(0,0,0,0.025)",
    };
  }
  return {
    surface: "#181a20",
    surfaceSolid: "#1b1d24",
    border: "rgba(255,255,255,0.10)",
    borderHi: "rgba(255,255,255,0.22)",
    fg: "#f5f5f7",
    fg2: "rgba(245,245,247,0.72)",
    fg3: "rgba(245,245,247,0.50)",
    tileBg: "rgba(255,255,255,0.05)",
    shadow:
      "0 14px 34px -24px rgba(0,0,0,0.72), 0 1px 2px rgba(0,0,0,0.38)",
    panelBg: "rgba(255,255,255,0.035)",
    whyBg: "rgba(255,255,255,0.05)",
    footerBg: "rgba(0,0,0,0.20)",
  };
}

// Stable hash → hue mapping. Same sceneId always yields the same hue.
function hueFor(sceneId: string): number {
  let h = 0;
  for (let i = 0; i < sceneId.length; i++) {
    h = (h * 31 + sceneId.charCodeAt(i)) >>> 0;
  }
  // Map into a perceptually-pleasing set: 5 anchors evenly spaced, jittered
  // by the hash so siblings differ a bit.
  const anchors = [40, 90, 160, 210, 280, 330];
  const a = anchors[h % anchors.length];
  const jitter = ((h >> 8) % 21) - 10; // ±10
  return (a + jitter + 360) % 360;
}

export function sceneColor(sceneId: string, mode: SceneMode = "vivid"): string {
  const C = mode === "muted" ? 0.075 : 0.155;
  return `oklch(0.72 ${C} ${hueFor(sceneId)})`;
}

export function relTime(iso: string): string {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

// Aside-brand multicolor conic gradient (used for orb + small accents)
export const ORB_GRADIENT =
  "conic-gradient(from 200deg, oklch(0.72 0.155 280), oklch(0.72 0.155 160), oklch(0.72 0.155 40), oklch(0.72 0.155 90), oklch(0.72 0.155 280))";
