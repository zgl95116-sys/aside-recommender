import { describe, it, expect } from "vitest";
import {
  decayedWeight, reinforce, rankInterests, INTEREST_HALF_LIFE_MS,
  salienceOf, topicsOf, foldInterests,
} from "./interests";
import type { Feedback } from "@shared/types";

const T0 = 1_700_000_000_000; // fixed base ms — tests never call Date.now()
const iso = (ms: number) => new Date(ms).toISOString();

function mk(
  action: Feedback["action"],
  over: { tags?: string[]; reasonCode?: Feedback["reasonCode"]; at?: number } = {},
): Feedback {
  return {
    cardId: "c", sceneId: "s", at: iso(over.at ?? T0), action,
    reasonCode: over.reasonCode,
    cardSnapshot: { title: "t", tags: over.tags ?? ["topic"], sourceType: "news", url: "u" },
  };
}

describe("decayedWeight", () => {
  it("equals the stored weight at the moment of access", () => {
    expect(decayedWeight({ topic: "x", weight: 8, lastAccessMs: T0 }, T0)).toBe(8);
  });

  it("halves after exactly one half-life", () => {
    expect(decayedWeight({ topic: "x", weight: 8, lastAccessMs: T0 }, T0 + INTEREST_HALF_LIFE_MS)).toBeCloseTo(4, 6);
  });

  it("decays toward zero over many half-lives", () => {
    expect(decayedWeight({ topic: "x", weight: 8, lastAccessMs: T0 }, T0 + 10 * INTEREST_HALF_LIFE_MS)).toBeLessThan(0.02);
  });
});

describe("reinforce", () => {
  it("creates a fresh interest when none exists yet", () => {
    expect(reinforce(undefined, "rust", 1, T0)).toEqual({ topic: "rust", weight: 1, lastAccessMs: T0 });
  });

  it("re-warms a decayed interest: decayed old + delta, clock reset to now", () => {
    const old = { topic: "rust", weight: 4, lastAccessMs: T0 };
    const out = reinforce(old, "rust", 1, T0 + INTEREST_HALF_LIFE_MS); // 4 decays to 2, +1 = 3
    expect(out.weight).toBeCloseTo(3, 6);
    expect(out.lastAccessMs).toBe(T0 + INTEREST_HALF_LIFE_MS);
  });

  it("supports negative delta (dislike) pulling the weight down", () => {
    expect(reinforce({ topic: "x", weight: 2, lastAccessMs: T0 }, "x", -1, T0).weight).toBeCloseTo(1, 6);
  });
});

describe("rankInterests", () => {
  it("orders by decayed weight, so a stale heavy interest falls behind a fresh light one", () => {
    const stale = { topic: "old", weight: 100, lastAccessMs: T0 };
    const fresh = { topic: "new", weight: 5, lastAccessMs: T0 + 20 * INTEREST_HALF_LIFE_MS };
    const ranked = rankInterests([stale, fresh], T0 + 20 * INTEREST_HALF_LIFE_MS);
    expect(ranked[0].topic).toBe("new"); // stale has decayed to ~0
  });
});

describe("salienceOf", () => {
  it("opened is positive, disliked strongly negative, skipped mildly negative", () => {
    expect(salienceOf(mk("opened"))).toBeGreaterThan(0);
    expect(salienceOf(mk("disliked"))).toBeLessThan(salienceOf(mk("skipped")));
    expect(salienceOf(mk("skipped"))).toBeLessThan(0);
  });

  it("a bad-timing dislike does not penalize the topic (timing, not taste)", () => {
    expect(salienceOf(mk("disliked", { reasonCode: "bad-timing" }))).toBe(0);
  });
});

describe("topicsOf", () => {
  it("normalizes tags to lowercase and trimmed", () => {
    expect(topicsOf(mk("opened", { tags: ["OpenAI", " Agent "] }))).toEqual(["openai", "agent"]);
  });

  it("drops empty tags", () => {
    expect(topicsOf(mk("opened", { tags: ["rust", "  ", ""] }))).toEqual(["rust"]);
  });
});

describe("foldInterests", () => {
  it("accumulates positive interest for opened topics", () => {
    const map = foldInterests([mk("opened", { tags: ["rust"], at: T0 })]);
    expect(map.get("rust")!.weight).toBeGreaterThan(0);
  });

  it("an open then a dislike on the same topic nets below the open alone", () => {
    const openOnly = foldInterests([mk("opened", { tags: ["x"], at: T0 })]).get("x")!;
    const openThenDislike = foldInterests([
      mk("opened", { tags: ["x"], at: T0 }),
      mk("disliked", { tags: ["x"], at: T0 + 1000 }),
    ]).get("x")!;
    expect(openThenDislike.weight).toBeLessThan(openOnly.weight);
  });

  it("processes events chronologically regardless of input order", () => {
    const map = foldInterests([
      mk("opened", { tags: ["x"], at: T0 + 5000 }),
      mk("opened", { tags: ["x"], at: T0 }),
    ]);
    expect(map.get("x")!.lastAccessMs).toBe(T0 + 5000);
  });
});
