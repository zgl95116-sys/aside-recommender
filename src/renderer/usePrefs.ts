import { useEffect, useState } from "react";
import type { Theme, SceneMode, Density } from "./theme";

export type Prefs = {
  theme: Theme;
  sceneMode: SceneMode;
  density: Density;
  autoStash: boolean;
};

const DEFAULTS: Prefs = {
  theme: "dark",
  sceneMode: "vivid",
  density: "standard",
  autoStash: true,
};

// Bumped when auto-stash became default-on so old persisted opt-outs don't
// leave the rail visibly pinned on the desktop after an upgrade.
const KEY = "aside.prefs.v4";

function read(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return DEFAULTS;
  }
}

export function usePrefs(): [Prefs, (patch: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState<Prefs>(() => read());
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {}
  }, [prefs]);
  const patch = (p: Partial<Prefs>) => setPrefs((cur) => ({ ...cur, ...p }));
  return [prefs, patch];
}

// Persisted set of card ids the user has dismissed/opened in this install.
// Keeping a local seen-set means new cards always rise to the top of the Rail
// even after a window reload, without burdening the main process.
const SEEN_KEY = "aside.seenCards.v1";

export function loadSeen(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export function saveSeen(seen: Set<string>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {}
}
