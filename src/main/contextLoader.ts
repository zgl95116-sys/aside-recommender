import fs from "node:fs";
import path from "node:path";
import type { ContextBundle, Scene, Feedback } from "@shared/types";
import { pickRecent, pickSince } from "./chronicleWatcher";
import {
  MAX_PER_SUMMARY_CHARS,
  MAX_PROFILE_CHARS,
  PENDING_SUMMARY_CHUNK_CHARS,
} from "./config";

function clamp(s: string, n: number) {
  return s.length > n ? s.slice(0, n) + "\n…[truncated]" : s;
}

// Trim memory_summary.md to high-signal sections only: "## User Profile" + "## User preferences".
// Skips "## General Tips" (chronicle-extension routing internals) and "## What's in Memory"
// (memory file index) which add token cost without improving recommendation quality.
export function trimProfile(raw: string): string {
  if (!raw) return "";
  const idx = raw.search(/^## (General Tips|What's in Memory)\b/m);
  const trimmed = idx >= 0 ? raw.slice(0, idx).trimEnd() : raw;
  return trimmed.length > MAX_PROFILE_CHARS ? trimmed.slice(0, MAX_PROFILE_CHARS) + "\n…[truncated]" : trimmed;
}

export function loadContext(opts: {
  chronicleDir: string;
  memorySummaryFile: string;
  preferenceProfileFile?: string;
  goalsFile: string;
  scene: Scene;
  recentFeedback: Feedback[];
  recentCardTitles: string[];
  recentCardUrls: string[];
  triggerFile: string;
  lastCardAt?: string | null;
}): ContextBundle {
  const longTermProfile = fs.existsSync(opts.memorySummaryFile)
    ? trimProfile(fs.readFileSync(opts.memorySummaryFile, "utf8")) : "";
  const preferenceProfile = opts.preferenceProfileFile && fs.existsSync(opts.preferenceProfileFile)
    ? fs.readFileSync(opts.preferenceProfileFile, "utf8") : "";
  const explicitGoals = fs.existsSync(opts.goalsFile)
    ? fs.readFileSync(opts.goalsFile, "utf8") : "";
  const last7 = pickRecent(opts.chronicleDir, 7); // newest 7 incl. trigger
  const triggerName = path.basename(opts.triggerFile);
  const recent = last7
    .filter(f => path.basename(f) !== triggerName)
    .slice(-6)
    .map(f => ({ file: path.basename(f), content: clamp(fs.readFileSync(f, "utf8"), MAX_PER_SUMMARY_CHARS) }));
  const triggerSummary = {
    file: triggerName,
    content: clamp(fs.readFileSync(opts.triggerFile, "utf8"), MAX_PER_SUMMARY_CHARS),
  };
  const pendingSummaries = pickSince(opts.chronicleDir, opts.lastCardAt, 8)
    .filter(f => path.basename(f) !== triggerName)
    .map(f => ({ file: path.basename(f), content: clamp(fs.readFileSync(f, "utf8"), PENDING_SUMMARY_CHUNK_CHARS) }));
  return {
    longTermProfile, preferenceProfile, explicitGoals,
    recentSummaries: recent, pendingSummaries,
    triggerSummary,
    scene: opts.scene,
    recentFeedback: opts.recentFeedback,
    recentCardTitles: opts.recentCardTitles,
    recentCardUrls: opts.recentCardUrls,
  };
}

// Prompt templates live in ./prompts. Re-export to preserve callers that still
// import `buildPrompt` from this module.
export { buildPrompt } from "./prompts";
