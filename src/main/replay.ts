// Replay-harness core: pick historical (trigger summary, scene) pairs from
// cards.jsonl, build the sandbox card history, and render the old-vs-new
// report. Pure (fs reads only) so the expensive agent loop stays in
// scripts/replay.ts and everything here is unit-testable.

import fs from "node:fs";
import path from "node:path";
import type { Card } from "@shared/types";
import type { RunOutcome } from "./pipeline";

export type ReplayPair = {
  triggerBase: string;
  /** Absolute path when the summary file still exists, else null. */
  triggerFile: string | null;
  sceneId: string;
  sceneName: string;
  oldCard: Card;
};

export type ReplayEntry = {
  pair: ReplayPair;
  outcome:
    | { kind: "skipped"; reason: "summary-missing" | "scene-missing" }
    | RunOutcome;
};

export type ReplayMeta = { at: string; agentBin: string; requested: number };

/** Newest-first distinct (trigger, scene) pairs that produced a card. */
export function selectReplayPairs(allCards: Card[], chronicleDir: string, k: number): ReplayPair[] {
  const pairs: ReplayPair[] = [];
  const seen = new Set<string>();
  for (let i = allCards.length - 1; i >= 0 && pairs.length < k; i--) {
    const c = allCards[i];
    const key = `${c.triggerSummaryFile}::${c.sceneId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const abs = path.join(chronicleDir, c.triggerSummaryFile);
    pairs.push({
      triggerBase: c.triggerSummaryFile,
      triggerFile: fs.existsSync(abs) ? abs : null,
      sceneId: c.sceneId,
      sceneName: c.sceneName,
      oldCard: c,
    });
  }
  return pairs;
}

/**
 * Card history for the sandbox CardStore: everything minus the replayed
 * trigger's own rows, so the new run is not "duplicate of its historical
 * self" while all other dedup stays realistic.
 */
export function sandboxCardRows(allCards: Card[], triggerBase: string): Card[] {
  return allCards.filter(c => c.triggerSummaryFile !== triggerBase);
}

export function renderReplayReport(entries: ReplayEntry[], meta: ReplayMeta): string {
  const lines: string[] = [
    "# Aside Replay Report",
    "",
    `- At: ${meta.at}`,
    `- Agent: ${meta.agentBin}`,
    `- Pairs requested: ${meta.requested}`,
    "- Context: current preference profile / goals / feedback (not a historical reconstruction)",
    "",
  ];
  entries.forEach((e, i) => {
    const p = e.pair;
    lines.push(`## ${i + 1}. ${p.triggerBase} × ${p.sceneName}`, "");
    lines.push(`OLD: [${p.oldCard.sourceType}] ${p.oldCard.title}`, `     ${p.oldCard.url}`, "");
    const o = e.outcome;
    if (o.kind === "skipped") lines.push(`NEW: (skipped — ${o.reason})`);
    else if (o.kind === "card") lines.push(`NEW: [${o.card.sourceType}] ${o.card.title}`, `     ${o.card.url}`);
    else if (o.kind === "no-recommendation") lines.push(`NEW: no card — ${o.reason}`);
    else if (o.kind === "agent-failed") lines.push(`NEW: agent-failed — ${o.detail}`);
    else lines.push(`NEW: ${o.kind}`);
    lines.push("");
  });
  return lines.join("\n");
}
