// Assembly layer: fold the three memory layers into one inference-time context
// and rank candidate cards. Pure (no IO) — callers pass feedback + persisted
// claims + the recent screen summary. This is the seam the pipeline will switch
// onto, replacing the old single recomputed preference-profile blob.

import type { Feedback } from "@shared/types";
import { decayedWeight, foldInterests, rankInterests, topicsOf, type Interest } from "./interests";
import { extractNow, type NowState } from "./nowContext";
import { activeClaims, type PreferenceClaim } from "./preferenceClaims";
import { scoreCard } from "./cardScore";

export type MemoryContext = {
  now: NowState;
  interests: Interest[];        // LATELY, ranked by decayed weight
  claims: PreferenceClaim[];    // PROFILE, active only
  knownTopics: string[];        // vocabulary harvested from feedback tags
  vetoTopics: Set<string>;      // topics governed by active dislike claims
};

export function buildMemoryContext(opts: {
  feedback: Feedback[];
  claims: PreferenceClaim[];
  recentSummaryText: string;
  nowMs: number;
}): MemoryContext {
  const knownTopics = [...new Set(opts.feedback.flatMap(topicsOf))];
  const now = extractNow(opts.recentSummaryText, knownTopics);
  const interests = rankInterests([...foldInterests(opts.feedback).values()], opts.nowMs);
  const claims = activeClaims(opts.claims, opts.nowMs);
  const vetoTopics = new Set(
    claims
      .filter(c => c.polarity === "dislike")
      .flatMap(c => (c.topics ?? []).map(t => t.trim().toLowerCase())),
  );
  return { now, interests, claims, knownTopics, vetoTopics };
}

/** Score + sort candidate cards (highest first); vetoed cards sink to the bottom. */
export function rankCandidates(
  candidates: { id: string; topics: string[] }[], ctx: MemoryContext, nowMs: number,
): { id: string; score: number; vetoed: boolean }[] {
  return candidates
    .map(c => {
      const { score, vetoed } = scoreCard(c.topics, {
        nowTopics: ctx.now.topics, interests: ctx.interests, vetoTopics: ctx.vetoTopics, nowMs,
      });
      return { id: c.id, score, vetoed };
    })
    .sort((a, b) => b.score - a.score);
}

/** Render the assembled memory as a compact text block for the agent prompt. */
export function renderMemoryContext(ctx: MemoryContext, nowMs: number, opts?: { maxInterests?: number }): string {
  const maxInterests = opts?.maxInterests ?? 8;
  const lines: string[] = ["## 当前在做什么 (NOW)"];
  if (ctx.now.meeting) lines.push("- 正在开会 / 演示 — 谨慎打扰");
  lines.push(
    ctx.now.topics.length
      ? `- 在做：${ctx.now.topics.join("、")}（把握度 ${ctx.now.confidence >= 0.6 ? "高" : "低"}）`
      : "- 当前任务不明确（屏幕信号弱，偏向用长期偏好）",
  );

  lines.push("", "## 最近在追什么 (LATELY，会随时间衰减)");
  const top = ctx.interests.slice(0, maxInterests).filter(i => decayedWeight(i, nowMs) > 0.05);
  if (top.length) {
    for (const i of top) lines.push(`- ${i.topic}（热度 ${decayedWeight(i, nowMs).toFixed(1)}）`);
  } else {
    lines.push("- 暂无近期兴趣信号");
  }

  lines.push("", "## 长期偏好 (PROFILE)");
  const likes = ctx.claims.filter(c => c.polarity === "like");
  const dislikes = ctx.claims.filter(c => c.polarity === "dislike");
  if (!likes.length && !dislikes.length) {
    lines.push("- 暂无长期结论");
  } else {
    for (const c of likes) lines.push(`- [喜欢] ${c.statement}`);
    for (const c of dislikes) lines.push(`- [避免] ${c.statement}`);
  }

  return lines.join("\n");
}
