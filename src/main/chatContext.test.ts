import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildChatContext } from "./chatContext";
import type { Card } from "@shared/types";

const NOW_MS = Date.parse("2026-07-02T10:00:00Z");

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-chatctx-"));
  const chron = path.join(root, "chron"); fs.mkdirSync(chron);
  const f = (name: string, content: string) => fs.writeFileSync(path.join(chron, name), content);
  f("2026-07-02T09-30-00-a-10min-memory-summary.md", "older summary");
  f("2026-07-02T09-40-00-b-10min-memory-summary.md", "trigger body");
  f("2026-07-02T09-50-00-c-10min-memory-summary.md", "newest summary");
  fs.writeFileSync(path.join(root, "memory_summary.md"), "## User Profile\nprofile-text");
  fs.writeFileSync(path.join(root, "goals.md"), "my goals");
  return { root, chron };
}

const card = (over: Partial<Card> = {}): Card => ({
  id: "c1", sceneId: "s", sceneName: "S", createdAt: "2026-07-02T09:41:00Z",
  title: "T", summary: "sum", url: "https://x.com", whyRelevant: "why",
  tags: [], sourceType: "paper",
  triggerSummaryFile: "2026-07-02T09-40-00-b-10min-memory-summary.md",
  agentReasoning: "full reasoning", ...over,
});

function build(env: ReturnType<typeof setup>, c = card()) {
  return buildChatContext({
    card: c, chronicleDir: env.chron,
    memorySummaryFile: path.join(env.root, "memory_summary.md"),
    goalsFile: path.join(env.root, "goals.md"),
    feedback: [], claims: [], nowMs: NOW_MS,
  });
}

describe("buildChatContext", () => {
  it("loads trigger summary content by card.triggerSummaryFile", () => {
    const ctx = build(setup());
    expect(ctx.triggerSummary?.content).toBe("trigger body");
    expect(ctx.triggerSummary?.file).toBe("2026-07-02T09-40-00-b-10min-memory-summary.md");
  });

  it("returns null trigger when the summary file was cleaned up", () => {
    const ctx = build(setup(), card({ triggerSummaryFile: "gone.md" }));
    expect(ctx.triggerSummary).toBeNull();
  });

  it("collects recent summaries excluding the trigger, newest last", () => {
    const ctx = build(setup());
    expect(ctx.recentSummaries.map(s => s.content)).toEqual(["older summary", "newest summary"]);
  });

  it("renders the three-layer memory block and profile/goals", () => {
    const ctx = build(setup());
    expect(ctx.memoryText).toContain("NOW");
    expect(ctx.memoryText).toContain("LATELY");
    expect(ctx.longTermProfile).toContain("profile-text");
    expect(ctx.goals).toBe("my goals");
  });

  it("records the newest summary basename for freshness bookkeeping", () => {
    const ctx = build(setup());
    expect(ctx.latestSummaryFile).toBe("2026-07-02T09-50-00-c-10min-memory-summary.md");
  });
});
