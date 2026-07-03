import { describe, it, expect } from "vitest";
import { buildMemoryContext, rankCandidates, renderMemoryContext } from "./memoryContext";
import type { PreferenceClaim } from "./preferenceClaims";
import type { Feedback } from "@shared/types";

const NOW = 1_700_000_000_000;

function fb(tags: string[], action: Feedback["action"] = "opened"): Feedback {
  return {
    cardId: "c", sceneId: "s", at: new Date(NOW).toISOString(), action,
    cardSnapshot: { title: "t", tags, sourceType: "news", url: "u" },
  };
}
function claim(over: Partial<PreferenceClaim>): PreferenceClaim {
  return { id: "x", statement: "s", polarity: "like", importance: 5, support: [], validFromMs: 1, source: "inferred", ...over };
}

describe("buildMemoryContext", () => {
  it("derives known topics + interests from feedback and NOW from the summary", () => {
    const ctx = buildMemoryContext({
      feedback: [fb(["rust", "async"]), fb(["rust"])], claims: [], recentSummaryText: "在调试 rust", nowMs: NOW,
    });
    expect(ctx.knownTopics).toContain("rust");
    expect(ctx.now.topics).toContain("rust");
    expect(ctx.interests.find(i => i.topic === "rust")).toBeTruthy();
  });

  it("exposes only active dislike claim topics as veto topics", () => {
    const ctx = buildMemoryContext({
      feedback: [], recentSummaryText: "", nowMs: NOW,
      claims: [
        claim({ id: "d", polarity: "dislike", topics: ["crypto"] }),
        claim({ id: "g", polarity: "dislike", topics: ["old"], invalidAtMs: NOW - 1 }), // expired → ignored
        claim({ id: "l", polarity: "like", topics: ["rust"] }),                          // like → not a veto
      ],
    });
    expect(ctx.vetoTopics.has("crypto")).toBe(true);
    expect(ctx.vetoTopics.has("old")).toBe(false);
    expect(ctx.vetoTopics.has("rust")).toBe(false);
  });
});

describe("rankCandidates", () => {
  it("ranks a current-task-relevant card above an unrelated one", () => {
    const ctx = buildMemoryContext({ feedback: [fb(["rust"])], claims: [], recentSummaryText: "rust", nowMs: NOW });
    const ranked = rankCandidates([{ id: "a", topics: ["rust"] }, { id: "b", topics: ["cooking"] }], ctx, NOW);
    expect(ranked[0].id).toBe("a");
  });

  it("vetoes a card matching an active dislike claim", () => {
    const ctx = buildMemoryContext({
      feedback: [], claims: [claim({ polarity: "dislike", topics: ["crypto"] })], recentSummaryText: "", nowMs: NOW,
    });
    const ranked = rankCandidates([{ id: "c", topics: ["crypto"] }], ctx, NOW);
    expect(ranked.find(r => r.id === "c")!.vetoed).toBe(true);
  });
});

describe("renderMemoryContext", () => {
  const base = {
    now: { topics: [] as string[], confidence: 0.2, meeting: false },
    interests: [], claims: [], knownTopics: [], vetoTopics: new Set<string>(),
  };

  it("renders NOW topics and flags meetings", () => {
    const text = renderMemoryContext({ ...base, now: { topics: ["rust"], confidence: 0.8, meeting: true } }, NOW);
    expect(text).toContain("rust");
    expect(text).toContain("开会");
  });

  it("lists top interests", () => {
    const text = renderMemoryContext({ ...base, interests: [{ topic: "agent", weight: 5, lastAccessMs: NOW }] }, NOW);
    expect(text).toContain("agent");
  });

  it("lists like and dislike claims distinctly", () => {
    const text = renderMemoryContext({
      ...base,
      claims: [
        claim({ statement: "likes hands-on", polarity: "like" }),
        claim({ statement: "avoids crypto", polarity: "dislike" }),
      ],
    }, NOW);
    expect(text).toContain("likes hands-on");
    expect(text).toContain("avoids crypto");
  });

  it("produces non-empty text for an empty context", () => {
    expect(renderMemoryContext(base, NOW).length).toBeGreaterThan(0);
  });
});
