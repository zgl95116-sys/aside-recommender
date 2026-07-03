// LATELY layer core: a topic's interest weight decays smoothly over time and is
// re-warmed (clock reset) whenever the user re-engages — replacing the old hard
// 2-week window. Pure + time-injected (nowMs param) so it is fully unit-testable.
// Decay-with-reinforcement follows MemoryBank / Generative Agents recency.

import type { Feedback } from "@shared/types";

export type Interest = { topic: string; weight: number; lastAccessMs: number };

const DAY_MS = 86_400_000;

/** Half-life of an interest's weight (~4 days). Re-engaging resets the clock. */
export const INTEREST_HALF_LIFE_MS = 4 * DAY_MS;

/** Current weight after exponential time-decay since last access. */
export function decayedWeight(it: Interest, nowMs: number, halfLifeMs = INTEREST_HALF_LIFE_MS): number {
  const dt = Math.max(0, nowMs - it.lastAccessMs);
  return it.weight * Math.pow(0.5, dt / halfLifeMs);
}

/**
 * Fold one new signal (delta: open=+, dislike/skip=−) into a topic: decay the
 * prior weight to now, add delta, reset the access clock. A fresh topic starts
 * from zero. This is what makes re-engagement "re-warm" a fading interest.
 */
export function reinforce(
  prev: Interest | undefined, topic: string, delta: number, nowMs: number, halfLifeMs = INTEREST_HALF_LIFE_MS,
): Interest {
  const decayed = prev ? decayedWeight(prev, nowMs, halfLifeMs) : 0;
  return { topic, weight: decayed + delta, lastAccessMs: nowMs };
}

/** Topics ordered by their decayed weight (freshest-strongest first). */
export function rankInterests(items: Interest[], nowMs: number, halfLifeMs = INTEREST_HALF_LIFE_MS): Interest[] {
  return [...items].sort((a, b) => decayedWeight(b, nowMs, halfLifeMs) - decayedWeight(a, nowMs, halfLifeMs));
}

// ─── Folding raw feedback into interest signals ─────────────────────────────

const SALIENCE: Record<Feedback["action"], number> = {
  opened: 1,
  disliked: -1.5,
  skipped: -0.5,
};

/** Signed strength of one feedback event as an interest signal. */
export function salienceOf(f: Feedback): number {
  // A bad-timing dislike is a timing complaint, not a taste signal — never
  // penalize the topic for it (mirrors feedbackStore / preferenceProfile).
  if (f.action === "disliked" && f.reasonCode === "bad-timing") return 0;
  return SALIENCE[f.action] ?? 0;
}

/** Normalized topic tags carried by a feedback event's card snapshot. */
export function topicsOf(f: Feedback): string[] {
  return (f.cardSnapshot.tags ?? [])
    .map(t => t.trim().toLowerCase())
    .filter(t => t.length > 0);
}

/**
 * Fold a feedback stream into per-topic interests, processing events in
 * chronological order so decay + reinforcement land on the right timeline.
 */
export function foldInterests(feedback: Feedback[]): Map<string, Interest> {
  const map = new Map<string, Interest>();
  const chronological = [...feedback].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const f of chronological) {
    const delta = salienceOf(f);
    if (delta === 0) continue;
    const at = Date.parse(f.at);
    for (const topic of topicsOf(f)) {
      map.set(topic, reinforce(map.get(topic), topic, delta, at));
    }
  }
  return map;
}
