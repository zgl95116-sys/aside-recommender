import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { computeMetrics } from "./metrics";
import type { Card, Feedback } from "@shared/types";

const NOW = new Date("2026-06-15T00:00:00Z");

function card(id: string, createdAt: string, sceneName = "A"): Card {
  return {
    id, sceneId: `scene-${sceneName}`, sceneName, createdAt,
    title: `t-${id}`, summary: "s", url: `https://blog-${id}.dev/post`, whyRelevant: "w",
    tags: [], sourceType: "news", triggerSummaryFile: "f.md",
  };
}

function fb(cardId: string, action: Feedback["action"], at: string, sceneName = "A"): Feedback {
  return {
    cardId, sceneId: `scene-${sceneName}`, at, action,
    cardSnapshot: { title: `t-${cardId}`, tags: [], sourceType: "news", url: `https://blog-${cardId}.dev/post` },
  };
}

function writeSummary(dir: string, name: string, text: string) {
  fs.writeFileSync(path.join(dir, `${name}-aa-10min-memory-summary.md`), text);
}

describe("computeMetrics", () => {
  let chron: string;
  beforeEach(() => { chron = fs.mkdtempSync(path.join(os.tmpdir(), "aside-metrics-")); });

  it("computes week cohorts, rates, and signal categories", () => {
    // c1: this week, opened, sustained dwell (2 post-open summaries show its domain)
    writeSummary(chron, "2026-06-10T08-15-00", "在读 blog-c1.dev 的文章");
    writeSummary(chron, "2026-06-10T08-25-00", "继续读 blog-c1.dev");
    // c2: this week, opened, hollow (a covering summary that never mentions it)
    writeSummary(chron, "2026-06-09T10-10-00", "在写代码，与推荐无关");

    const cards = [
      card("c1", "2026-06-10T08:00:00Z"),
      card("c2", "2026-06-09T09:55:00Z"),
      card("c3", "2026-06-12T08:00:00Z"),          // ignored (no feedback)
      card("c4", "2026-06-13T08:00:00Z"),          // skipped
      card("c8", "2026-06-12T06:55:00Z"),          // opened, no Chronicle coverage → unknown
      card("c5", "2026-06-05T08:00:00Z", "B"),     // last week, disliked
      card("c6", "2026-06-01T00:00:00Z", "B"),     // exactly now-14d → last week (inclusive from)
      card("c7", "2026-05-20T08:00:00Z", "B"),     // outside both windows
    ];
    const feedback = [
      fb("c1", "opened", "2026-06-10T08:05:00Z"),
      fb("c2", "opened", "2026-06-09T10:00:00Z"),
      fb("c4", "skipped", "2026-06-13T09:00:00Z"),
      fb("c8", "opened", "2026-06-12T07:00:00Z"),
      fb("c5", "disliked", "2026-06-05T09:00:00Z", "B"),
    ];

    const m = computeMetrics({ cards, feedback, chronicleDir: chron, now: NOW });

    expect(m.thisWeek.cards).toBe(5);
    expect(m.thisWeek.openedCards).toBe(3);            // c1, c2, c8
    expect(m.thisWeek.effectiveOpenedCards).toBe(1);   // c1 only (c2 hollow, c8 unknown)
    expect(m.thisWeek.unknownCoverageOpenedCards).toBe(1); // c8
    expect(m.thisWeek.skippedCards).toBe(1);           // c4
    expect(m.thisWeek.ignoredCards).toBe(1);           // c3 (skip counts as interaction)
    expect(m.thisWeek.effectiveOpenRate).toBeCloseTo(0.2);
    expect(m.thisWeek.ignoreRate).toBeCloseTo(0.2);

    expect(m.lastWeek.cards).toBe(2);                  // c5 + boundary c6; c7 excluded
    expect(m.lastWeek.dislikedCards).toBe(1);
    expect(m.lastWeek.ignoredCards).toBe(1);           // c6
    expect(m.lastWeek.openRate).toBe(0);               // 0/2 is 0, not null
  });

  it("aggregates per-scene over 14d sorted by cards desc", () => {
    const cards = [
      card("a1", "2026-06-10T08:00:00Z", "A"),
      card("a2", "2026-06-11T08:00:00Z", "A"),
      card("b1", "2026-06-04T08:00:00Z", "B"),
      card("x1", "2026-05-01T08:00:00Z", "B"),   // outside 14d, excluded
    ];
    const m = computeMetrics({
      cards,
      feedback: [fb("a1", "opened", "2026-06-10T08:05:00Z", "A")],
      chronicleDir: chron, now: NOW,
    });
    expect(m.scenes.map(s => s.sceneName)).toEqual(["A", "B"]);
    expect(m.scenes[0]).toMatchObject({ cards: 2, openedCards: 1 });
    expect(m.scenes[1]).toMatchObject({ cards: 1, openedCards: 0 });
  });

  it("returns null rates on empty cohorts", () => {
    const m = computeMetrics({ cards: [], feedback: [], chronicleDir: chron, now: NOW });
    expect(m.thisWeek.cards).toBe(0);
    expect(m.thisWeek.openRate).toBeNull();
    expect(m.thisWeek.effectiveOpenRate).toBeNull();
    expect(m.scenes).toEqual([]);
  });
});
