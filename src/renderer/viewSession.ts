import type { Card } from "../shared/types";

export type ViewSurface = "preview" | "panel";
export type ViewTarget = { cardId: string; surface: ViewSurface } | null;
export type ViewFlush = { cardId: string; surface: ViewSurface; ms: number };

/** Ignore blips shorter than this — cursor sweeping across tiles is not reading. */
export const VIEW_MIN_MS = 800;
/** Cap one session — a parked cursor must not count as an hour of attention. */
export const VIEW_SESSION_CAP_MS = 5 * 60_000;

/**
 * Which card's CONTENT is on screen right now. Rail tiles don't count — they
 * only show a scene initial, so they say nothing about content interest.
 */
export function deriveViewTarget(
  view: "idle" | "expanded" | "settings",
  hoverIndex: number | null,
  focusIndex: number,
  panelClosing: boolean,
  cards: Card[],
): ViewTarget {
  if (view === "idle" && hoverIndex != null && cards[hoverIndex]) {
    return { cardId: cards[hoverIndex].id, surface: "preview" };
  }
  if (view === "expanded" && !panelClosing && cards[focusIndex]) {
    return { cardId: cards[focusIndex].id, surface: "panel" };
  }
  return null;
}

export class ViewSessionTracker {
  private current: { cardId: string; surface: ViewSurface; startedAt: number } | null = null;

  /** Feed the latest target; returns a flush when the previous session ends. */
  update(target: ViewTarget, nowMs: number): ViewFlush | null {
    if (this.current && target &&
        this.current.cardId === target.cardId && this.current.surface === target.surface) {
      return null;
    }
    const flush = this.end(nowMs);
    if (target) this.current = { ...target, startedAt: nowMs };
    return flush;
  }

  /** End any in-flight session (target gone, unmount). */
  end(nowMs: number): ViewFlush | null {
    if (!this.current) return null;
    const ms = Math.min(nowMs - this.current.startedAt, VIEW_SESSION_CAP_MS);
    const done = ms >= VIEW_MIN_MS
      ? { cardId: this.current.cardId, surface: this.current.surface, ms }
      : null;
    this.current = null;
    return done;
  }
}
