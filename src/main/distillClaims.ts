// Phase 3 idle reflection: distill recent open/dislike behavior and chat
// follow-up questions into durable PROFILE claims ("what kind of user is
// this"). Runs off the hot path (idle/scheduled), low frequency. LLM
// injected; prompt + parse are unit-testable. Mirrors Generative Agents
// reflection — turn observations into cited insights.

import type { Card, ChatTurn, Feedback } from "@shared/types";
import type { PreferenceClaim } from "./preferenceClaims";
import type { RunAgentOpts, RunAgentResult } from "./recommender";
import { DISTILL_TIMEOUT_MS } from "./config";

type ClaimDraft = { statement: string; polarity: "like" | "dislike"; importance: number; topics: string[] };

const VALID_POLARITY = new Set(["like", "dislike"]);

export function buildDistillPrompt(opts: { opened: string[]; disliked: { title: string; reason?: string }[]; topics: string[] }): string {
  return `根据用户最近对推荐卡的反应，提炼 2-5 条关于这个用户**长期稳定口味**的结论。

最近打开（喜欢）的卡：
${opts.opened.slice(0, 15).map(t => `- ${t}`).join("\n") || "（无）"}

最近踩掉（不喜欢）的卡：
${opts.disliked.slice(0, 15).map(d => `- ${d.title}${d.reason ? `（理由：${d.reason}）` : ""}`).join("\n") || "（无）"}

最近活跃话题：${opts.topics.slice(0, 20).join("、") || "（无）"}

只输出严格 JSON 数组（不要解释、不要 fence）：
[{"statement":"<一句话结论，如『偏好能上手的工程实现，不爱纯综述』>","polarity":"like|dislike","importance":<1到10>,"topics":["相关话题"]}]
提炼稳定规律，别把一次性的事当结论。`;
}

export function parseDistillResponse(rawOuter: string): ClaimDraft[] {
  let inner = rawOuter.trim();
  try {
    const env = JSON.parse(inner);
    if (env && typeof env === "object" && typeof (env as { result?: unknown }).result === "string") {
      inner = (env as { result: string }).result;
    }
  } catch { /* not an envelope */ }
  const fenced = inner.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) inner = fenced[1];
  inner = inner.trim();

  let parsed: unknown;
  try { parsed = JSON.parse(inner); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((x): x is { statement: string; polarity: string; importance: number; topics?: unknown } =>
      !!x && typeof x === "object"
      && typeof (x as { statement?: unknown }).statement === "string"
      && VALID_POLARITY.has((x as { polarity?: unknown }).polarity as string)
      && typeof (x as { importance?: unknown }).importance === "number")
    .map(x => ({
      statement: x.statement,
      polarity: x.polarity as "like" | "dislike",
      importance: x.importance,
      topics: Array.isArray(x.topics) ? x.topics.filter((t): t is string => typeof t === "string") : [],
    }));
}

/** Distill durable claims from feedback. Returns [] on no history or any failure. */
export async function distillClaims(opts: {
  feedback: Feedback[];
  runAgent: (o: RunAgentOpts) => Promise<RunAgentResult>;
  nowMs: number;
  idPrefix?: string;
  logger?: (line: string) => void;
}): Promise<PreferenceClaim[]> {
  const log = opts.logger ?? (() => {});
  const opened = opts.feedback.filter(f => f.action === "opened").map(f => f.cardSnapshot.title);
  const disliked = opts.feedback.filter(f => f.action === "disliked").map(f => ({ title: f.cardSnapshot.title, reason: f.reason }));
  if (!opened.length && !disliked.length) return [];
  const topics = [...new Set(opts.feedback.flatMap(f => f.cardSnapshot.tags ?? []))];

  let res: RunAgentResult;
  try {
    res = await opts.runAgent({
      prompt: buildDistillPrompt({ opened, disliked, topics }),
      timeoutMs: DISTILL_TIMEOUT_MS,
      skipValidation: true,
    });
  } catch (e) {
    log(`distillClaims agent threw: ${String(e).slice(0, 120)}`);
    return [];
  }
  if (res.kind !== "ok") { log(`distillClaims agent ${res.kind}`); return []; }

  const prefix = opts.idPrefix ?? "claim";
  return parseDistillResponse(res.rawStdout).map((d, i) => ({
    id: `${prefix}-${i}`,
    statement: d.statement,
    polarity: d.polarity,
    importance: d.importance,
    topics: d.topics,
    support: [],
    validFromMs: opts.nowMs,
    source: "inferred" as const,
  }));
}

/** Run distillation at most every 6h, and only after enough new feedback. */
export const DISTILL_INTERVAL_MS = 6 * 3_600_000;
export const DISTILL_MIN_NEW_FEEDBACK = 5;

/** Whether the idle reflection job should run now (throttled + min-evidence). */
export function shouldDistill(opts: {
  lastDistillMs: number | null;
  nowMs: number;
  newFeedbackSince: number;
  intervalMs?: number;
  minNew?: number;
}): boolean {
  if (opts.newFeedbackSince < (opts.minNew ?? DISTILL_MIN_NEW_FEEDBACK)) return false;
  if (opts.lastDistillMs == null) return true;
  return opts.nowMs - opts.lastDistillMs >= (opts.intervalMs ?? DISTILL_INTERVAL_MS);
}

/** Persist policy: user-picked claims are kept; inferred claims are replaced wholesale. */
export function mergeClaims(existing: PreferenceClaim[], freshInferred: PreferenceClaim[]): PreferenceClaim[] {
  return [...existing.filter(c => c.source === "user"), ...freshInferred];
}

// ─── Chat question distillation ────────────────────────────────────────────
//
// Beyond bare "they followed up" (Step 1, preferenceProfile), the user's own
// question text reveals *how* they think — do they ask "how do I build this",
// "how does this compare to X", or "why does this matter"? Distilling those
// into durable claims lets the recommender match depth and framing.

export function buildChatDistillPrompt(opts: {
  questions: { cardTitle: string; question: string; sceneName?: string }[];
  topics: string[];
}): string {
  const qs = opts.questions.slice(0, 30);
  return `根据用户在推荐卡上的**追问问题**，提炼 2-5 条关于这个用户**长期稳定的提问风格和兴趣深度**的结论。
这些问题是用户主动问的，比单纯点开卡更强地反映真实关心点。

最近追问（按时间倒序，最多 ${qs.length} 条）：
${qs.map(q => `- [${q.sceneName ?? "?"}] 卡《${q.cardTitle}》→ 用户问：${q.question}`).join("\n") || "（无）"}

涉及话题：${opts.topics.slice(0, 20).join("、") || "（无）"}

只输出严格 JSON 数组（不要解释、不要 fence）：
[{"statement":"<一句话结论，如『偏好追问工程落地和实现细节，而非概念综述』>","polarity":"like","importance":<1到10>,"topics":["相关话题"]}]
要求：
- polarity 几乎总是 like（追问本身就是正信号），除非用户明显在抱怨。
- 提炼稳定风格（如"爱对比"、"关心底层原理"、"要可落地的步骤"），别复述单条问题。
- importance 反映追问的集中度和深度，反复问的话题给高分。`;
}

/** Distill durable claims from user chat questions. Returns [] on no questions or any failure. */
export async function distillChatClaims(opts: {
  chatTurns: ChatTurn[];
  cards: Card[];
  runAgent: (o: RunAgentOpts) => Promise<RunAgentResult>;
  nowMs: number;
  idPrefix?: string;
  logger?: (line: string) => void;
}): Promise<PreferenceClaim[]> {
  const log = opts.logger ?? (() => {});
  const byId = new Map(opts.cards.map(c => [c.id, c]));
  const userTurns = opts.chatTurns
    .filter(t => t.role === "user" && t.text.trim())
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  if (!userTurns.length) return [];

  const questions = userTurns.map(t => {
    const c = byId.get(t.cardId);
    return {
      cardTitle: c?.title ?? t.cardId,
      question: t.text.trim(),
      sceneName: c?.sceneName,
    };
  });
  const topics = [...new Set(userTurns.flatMap(t => byId.get(t.cardId)?.tags ?? []))];

  let res: RunAgentResult;
  try {
    res = await opts.runAgent({
      prompt: buildChatDistillPrompt({ questions, topics }),
      timeoutMs: DISTILL_TIMEOUT_MS,
      skipValidation: true,
    });
  } catch (e) {
    log(`distillChatClaims agent threw: ${String(e).slice(0, 120)}`);
    return [];
  }
  if (res.kind !== "ok") { log(`distillChatClaims agent ${res.kind}`); return []; }

  const prefix = opts.idPrefix ?? "chatclaim";
  return parseDistillResponse(res.rawStdout).map((d, i) => ({
    id: `${prefix}-${i}`,
    statement: d.statement,
    polarity: d.polarity,
    importance: d.importance,
    topics: d.topics,
    support: [],
    validFromMs: opts.nowMs,
    source: "inferred" as const,
  }));
}

/** Run chat-question distillation at most every 6h, and only after enough new user turns. */
export const DISTILL_CHAT_MIN_NEW_TURNS = 3;

export function shouldDistillChat(opts: {
  lastDistillMs: number | null;
  nowMs: number;
  newTurnsSince: number;
  intervalMs?: number;
  minNew?: number;
}): boolean {
  if (opts.newTurnsSince < (opts.minNew ?? DISTILL_CHAT_MIN_NEW_TURNS)) return false;
  if (opts.lastDistillMs == null) return true;
  return opts.nowMs - opts.lastDistillMs >= (opts.intervalMs ?? DISTILL_INTERVAL_MS);
}
