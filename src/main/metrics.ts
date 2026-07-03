// Weekly recommendation-quality metrics for the Settings panel. Pure: derived
// on demand from cards.jsonl + feedback.jsonl + Chronicle dwell, no state.

import type { Card, Feedback, RecommenderMetrics, SceneMetrics, WeekMetrics } from "@shared/types";
import { analyzeOpenDwell } from "./dwellSignals";

const WEEK_MS = 7 * 86_400_000;
/** Two full weeks of opens can exceed the profile's 40-open cap. */
const METRICS_MAX_OPENS = 200;

function ratio(n: number, d: number): number | null {
  return d ? n / d : null;
}

export function computeMetrics(opts: {
  cards: Card[];
  feedback: Feedback[];
  chronicleDir: string;
  now?: Date;
}): RecommenderMetrics {
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const outcomes = analyzeOpenDwell({
    feedback: opts.feedback, chronicleDir: opts.chronicleDir, now,
    lookbackDays: 14, maxOpens: METRICS_MAX_OPENS,
  });

  const effectiveIds = new Set<string>();
  const judgedOpenIds = new Set<string>(); // ≥1 outcome with Chronicle coverage
  for (const o of outcomes) {
    if (o.tier === "sustained" || o.tier === "brief") effectiveIds.add(o.cardId);
    if (o.tier !== "unknown") judgedOpenIds.add(o.cardId);
  }
  const openedIds = new Set(opts.feedback.filter(f => f.action === "opened").map(f => f.cardId));
  const dislikedIds = new Set(opts.feedback.filter(f => f.action === "disliked").map(f => f.cardId));
  const skippedIds = new Set(opts.feedback.filter(f => f.action === "skipped").map(f => f.cardId));

  function weekMetrics(fromMs: number, toMs: number): WeekMetrics {
    const cohort = opts.cards.filter(c => {
      const t = new Date(c.createdAt).getTime();
      return t >= fromMs && t < toMs;
    });
    let opened = 0, effective = 0, unknown = 0, disliked = 0, skipped = 0, ignored = 0;
    for (const c of cohort) {
      const isOpened = openedIds.has(c.id);
      if (isOpened) opened++;
      if (effectiveIds.has(c.id)) effective++;
      if (isOpened && !judgedOpenIds.has(c.id)) unknown++;
      if (dislikedIds.has(c.id)) disliked++;
      if (skippedIds.has(c.id)) skipped++;
      if (!isOpened && !dislikedIds.has(c.id) && !skippedIds.has(c.id)) ignored++;
    }
    const n = cohort.length;
    return {
      from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(),
      cards: n,
      openedCards: opened, effectiveOpenedCards: effective,
      unknownCoverageOpenedCards: unknown,
      dislikedCards: disliked, skippedCards: skipped, ignoredCards: ignored,
      openRate: ratio(opened, n),
      effectiveOpenRate: ratio(effective, n),
      dislikeRate: ratio(disliked, n),
      ignoreRate: ratio(ignored, n),
    };
  }

  const sceneAgg = new Map<string, SceneMetrics>();
  for (const c of opts.cards) {
    const t = new Date(c.createdAt).getTime();
    if (t < nowMs - 2 * WEEK_MS || t >= nowMs) continue;
    const cur = sceneAgg.get(c.sceneId) ?? {
      sceneId: c.sceneId, sceneName: c.sceneName,
      cards: 0, openedCards: 0, effectiveOpenedCards: 0, dislikedCards: 0, skippedCards: 0,
    };
    cur.cards++;
    if (openedIds.has(c.id)) cur.openedCards++;
    if (effectiveIds.has(c.id)) cur.effectiveOpenedCards++;
    if (dislikedIds.has(c.id)) cur.dislikedCards++;
    if (skippedIds.has(c.id)) cur.skippedCards++;
    sceneAgg.set(c.sceneId, cur);
  }
  const scenes = [...sceneAgg.values()]
    .sort((a, b) => b.cards - a.cards || a.sceneName.localeCompare(b.sceneName));

  return {
    generatedAt: now.toISOString(),
    thisWeek: weekMetrics(nowMs - WEEK_MS, nowMs),
    lastWeek: weekMetrics(nowMs - 2 * WEEK_MS, nowMs - WEEK_MS),
    scenes,
  };
}
