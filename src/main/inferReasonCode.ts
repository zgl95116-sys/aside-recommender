// Classify a free-text dislike reason into one of the four structured
// DislikeReasonCode buckets, so the existing reason-routing in feedbackStore /
// preferenceProfile (duplicate / irrelevant / bad-timing / too-generic) stops
// running blind. The LLM call is injected so the parsing logic stays unit-testable.

import type { DislikeReasonCode } from "@shared/types";
import type { RunAgentOpts, RunAgentResult } from "./recommender";

const VALID = new Set<DislikeReasonCode>(["duplicate", "irrelevant", "bad-timing", "too-generic"]);

/** Below this model-reported confidence we keep the code unspecified (null). */
const CONFIDENCE_MIN = 0.6;

/** Classification is cheap; keep it well under the card-gen timeout. */
const REASON_TIMEOUT_MS = 30_000;

/**
 * Parse the agent's classification output into a code, or null when it is
 * "none", an unknown label, too low-confidence, or unparseable. Never throws —
 * backfill and the live path both want "leave it unspecified" on any doubt.
 */
export function parseReasonResponse(rawOuter: string): DislikeReasonCode | null {
  let inner = rawOuter.trim();
  // The CLI may wrap the payload in { result: "..." }. Unwrap if present.
  try {
    const env = JSON.parse(inner);
    if (env && typeof env === "object" && typeof (env as { result?: unknown }).result === "string") {
      inner = (env as { result: string }).result;
    }
  } catch { /* not an envelope — fall through */ }
  const fenced = inner.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) inner = fenced[1];
  inner = inner.trim();

  let parsed: unknown;
  try { parsed = JSON.parse(inner); } catch { return null; }
  if (!parsed || typeof parsed !== "object") return null;
  const rec = parsed as { code?: unknown; confidence?: unknown };
  if (typeof rec.code !== "string" || !VALID.has(rec.code as DislikeReasonCode)) return null;
  if (typeof rec.confidence === "number" && rec.confidence < CONFIDENCE_MIN) return null;
  return rec.code as DislikeReasonCode;
}

/** Prompt that maps a free-text dislike reason + card title onto the 4 codes. */
export function buildReasonPrompt(reason: string, cardTitle: string): string {
  return `你在把用户「踩掉一张推荐卡」时写的理由，归类成 4 个固定原因之一。

卡片标题：${cardTitle}
用户踩它时写的理由：${reason}

四个原因码：
- duplicate：这个资源/主题之前推过、重复了、已经看过了
- irrelevant：跟我无关、不关注、不感兴趣的方向
- bad-timing：内容本身没问题，只是此刻不想被打扰 / 时机不对
- too-generic：太泛、没信息量、不够具体、说了等于没说

只输出严格 JSON（不要解释、不要 fence）：
{"code":"<duplicate|irrelevant|bad-timing|too-generic|none>","confidence":<0 到 1>}
拿不准就用 "none"。`;
}

/**
 * Infer a structured reason code from a free-text dislike reason. Returns null
 * when there is no text, the agent fails, or the answer is low-confidence —
 * callers treat null as "leave unspecified".
 */
export async function inferReasonCode(opts: {
  reason: string;
  cardTitle: string;
  runAgent: (o: RunAgentOpts) => Promise<RunAgentResult>;
  logger?: (line: string) => void;
}): Promise<DislikeReasonCode | null> {
  const log = opts.logger ?? (() => {});
  const reason = opts.reason?.trim();
  if (!reason) return null; // no free text → nothing to classify

  let res: RunAgentResult;
  try {
    res = await opts.runAgent({
      prompt: buildReasonPrompt(reason, opts.cardTitle),
      timeoutMs: REASON_TIMEOUT_MS,
      skipValidation: true,
    });
  } catch (e) {
    log(`inferReasonCode agent threw: ${String(e).slice(0, 120)}`);
    return null;
  }
  if (res.kind !== "ok") {
    log(`inferReasonCode agent ${res.kind}`);
    return null;
  }
  return parseReasonResponse(res.rawStdout);
}
