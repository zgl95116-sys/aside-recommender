// Candidate-card scoring that fuses the memory layers: relevance to the current
// task (NOW) + decayed recent-interest match (LATELY), with durable dislikes
// (PROFILE → vetoTopics) hard-excluding a card. Pure + time-injected.
// Mirrors the Generative Agents recency×relevance idea, mapped onto our layers.

import { decayedWeight, type Interest } from "./interests";

export type ScoreInput = {
  nowTopics: string[];           // topics of what the user is doing now (NOW layer)
  interests: Interest[];         // LATELY layer
  vetoTopics?: Set<string>;      // durable dislikes (PROFILE) — hard exclude
  nowMs: number;
  weights?: { now: number; lately: number };
};

/** NOW is weighted above LATELY: a strong current-task signal leads taste. */
const DEFAULT_WEIGHTS = { now: 2, lately: 1 };

const norm = (t: string) => t.trim().toLowerCase();

export function scoreCard(cardTopics: string[], opts: ScoreInput): { score: number; vetoed: boolean } {
  const topics = cardTopics.map(norm).filter(Boolean);
  const vetoed = !!opts.vetoTopics && topics.some(t => opts.vetoTopics!.has(t));
  if (vetoed) return { score: -Infinity, vetoed: true };

  const w = opts.weights ?? DEFAULT_WEIGHTS;
  const nowSet = new Set(opts.nowTopics.map(norm));
  const nowOverlap = topics.filter(t => nowSet.has(t)).length;

  const byTopic = new Map(opts.interests.map(i => [i.topic, i]));
  const latelyScore = topics.reduce((sum, t) => {
    const it = byTopic.get(t);
    return sum + (it ? decayedWeight(it, opts.nowMs) : 0);
  }, 0);

  return { score: w.now * nowOverlap + w.lately * latelyScore, vetoed: false };
}
