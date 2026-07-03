// First-turn context assembly for card chat. IO lives here; the prompt text
// itself is built in prompts.ts from this plain-data bundle.

import fs from "node:fs";
import path from "node:path";
import type { Card, Feedback } from "@shared/types";
import type { PreferenceClaim } from "./preferenceClaims";
import { buildMemoryContext, renderMemoryContext } from "./memoryContext";
import { pickRecent } from "./chronicleWatcher";
import { trimProfile } from "./contextLoader";
import {
  CHAT_RECENT_SUMMARY_CHARS,
  CHAT_RECENT_SUMMARY_COUNT,
  CHAT_TRIGGER_SUMMARY_CHARS,
} from "./config";

export type ChatContext = {
  card: Card;
  /** null → the triggering summary file has been rotated away. */
  triggerSummary: { file: string; content: string } | null;
  /** Excludes the trigger file; newest last. */
  recentSummaries: { file: string; content: string }[];
  /** Rendered NOW / LATELY / PROFILE block (same renderer as the pipeline). */
  memoryText: string;
  longTermProfile: string;
  goals: string;
  /** Newest summary basename at build time — resume-freshness bookkeeping. */
  latestSummaryFile: string | null;
};

function clamp(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + "\n…[truncated]" : s;
}

export function buildChatContext(opts: {
  card: Card;
  chronicleDir: string;
  memorySummaryFile: string;
  goalsFile: string;
  feedback: Feedback[];
  claims: PreferenceClaim[];
  nowMs: number;
}): ChatContext {
  let triggerSummary: ChatContext["triggerSummary"] = null;
  try {
    const raw = fs.readFileSync(path.join(opts.chronicleDir, opts.card.triggerSummaryFile), "utf8");
    triggerSummary = { file: opts.card.triggerSummaryFile, content: clamp(raw, CHAT_TRIGGER_SUMMARY_CHARS) };
  } catch { /* rotated away — prompt will say so */ }

  const recentSummaries = pickRecent(opts.chronicleDir, CHAT_RECENT_SUMMARY_COUNT + 1)
    .filter(f => path.basename(f) !== opts.card.triggerSummaryFile)
    .slice(-CHAT_RECENT_SUMMARY_COUNT)
    .flatMap(f => {
      try { return [{ file: path.basename(f), content: clamp(fs.readFileSync(f, "utf8"), CHAT_RECENT_SUMMARY_CHARS) }]; }
      catch { return []; }
    });

  const memoryText = renderMemoryContext(buildMemoryContext({
    feedback: opts.feedback,
    claims: opts.claims,
    recentSummaryText: recentSummaries.map(s => s.content).join("\n"),
    nowMs: opts.nowMs,
  }), opts.nowMs);

  const longTermProfile = fs.existsSync(opts.memorySummaryFile)
    ? trimProfile(fs.readFileSync(opts.memorySummaryFile, "utf8")) : "";
  const goals = fs.existsSync(opts.goalsFile) ? fs.readFileSync(opts.goalsFile, "utf8") : "";
  const newest = pickRecent(opts.chronicleDir, 1)[0];
  return {
    card: opts.card, triggerSummary, recentSummaries, memoryText, longTermProfile, goals,
    latestSummaryFile: newest ? path.basename(newest) : null,
  };
}
