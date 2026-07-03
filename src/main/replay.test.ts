import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { selectReplayPairs, sandboxCardRows, renderReplayReport, type ReplayEntry } from "./replay";
import type { Card } from "@shared/types";

function card(id: string, trigger: string, sceneId = "scene-a", createdAt = "2026-06-10T08:00:00Z"): Card {
  return {
    id, sceneId, sceneName: sceneId.replace("scene-", ""), createdAt,
    title: `t-${id}`, summary: "s", url: `https://e.dev/${id}`, whyRelevant: "w",
    tags: [], sourceType: "news", triggerSummaryFile: trigger,
  };
}

describe("selectReplayPairs", () => {
  let chron: string;
  beforeEach(() => { chron = fs.mkdtempSync(path.join(os.tmpdir(), "aside-replay-")); });

  it("takes newest-first distinct (trigger, scene) pairs and marks missing summaries", () => {
    fs.writeFileSync(path.join(chron, "s2.md"), "x");
    fs.writeFileSync(path.join(chron, "s3.md"), "x");
    const cards = [
      card("1", "s1.md"),                 // oldest; s1.md does not exist
      card("2", "s2.md"),
      card("3", "s2.md"),                 // same (trigger, scene) as "2" → one pair
      card("4", "s3.md", "scene-b"),      // newest
    ];
    const pairs = selectReplayPairs(cards, chron, 5);
    expect(pairs.map(p => p.oldCard.id)).toEqual(["4", "3", "1"]);
    expect(pairs[0].triggerFile).toBe(path.join(chron, "s3.md"));
    expect(pairs[2].triggerFile).toBeNull(); // s1.md missing
  });

  it("caps at k", () => {
    fs.writeFileSync(path.join(chron, "s1.md"), "x");
    fs.writeFileSync(path.join(chron, "s2.md"), "x");
    const pairs = selectReplayPairs([card("1", "s1.md"), card("2", "s2.md")], chron, 1);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].oldCard.id).toBe("2");
  });
});

describe("sandboxCardRows", () => {
  it("drops only the replayed trigger's own rows", () => {
    const rows = sandboxCardRows([card("1", "s1.md"), card("2", "s2.md"), card("3", "s1.md")], "s1.md");
    expect(rows.map(c => c.id)).toEqual(["2"]);
  });
});

describe("renderReplayReport", () => {
  it("renders old vs new for every outcome shape", () => {
    const mk = (id: string, trigger: string): ReplayEntry["pair"] => ({
      triggerBase: trigger, triggerFile: `/tmp/${trigger}`,
      sceneId: "scene-a", sceneName: "a", oldCard: card(id, trigger),
    });
    const entries: ReplayEntry[] = [
      { pair: mk("1", "s1.md"), outcome: { kind: "card", card: card("9", "s1.md") } },
      { pair: mk("2", "s2.md"), outcome: { kind: "no-recommendation", reason: "nothing new" } },
      { pair: mk("3", "s3.md"), outcome: { kind: "agent-failed", detail: "auth-error" } },
      { pair: { ...mk("4", "s4.md"), triggerFile: null }, outcome: { kind: "skipped", reason: "summary-missing" } },
    ];
    const md = renderReplayReport(entries, { at: "2026-06-10T12:00:00Z", agentBin: "codex", requested: 4 });
    expect(md).toContain("# Aside Replay Report");
    expect(md).toContain("OLD: [news] t-1");
    expect(md).toContain("NEW: [news] t-9");
    expect(md).toContain("NEW: no card — nothing new");
    expect(md).toContain("NEW: agent-failed — auth-error");
    expect(md).toContain("skipped — summary-missing");
    expect(md).toContain("current preference profile");
  });
});
