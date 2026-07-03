import { describe, it, expect } from "vitest";
import { scoreCard } from "./cardScore";
import type { Interest } from "./interests";

const T0 = 1_700_000_000_000;
const DAY = 86_400_000;
const interest = (topic: string, weight: number, lastAccessMs = T0): Interest => ({ topic, weight, lastAccessMs });

describe("scoreCard", () => {
  it("scores higher when card topics overlap the current task", () => {
    const a = scoreCard(["rust", "async"], { nowTopics: ["rust"], interests: [], nowMs: T0 });
    const b = scoreCard(["cooking"], { nowTopics: ["rust"], interests: [], nowMs: T0 });
    expect(a.score).toBeGreaterThan(b.score);
  });

  it("scores higher when card topics match recent interests", () => {
    const a = scoreCard(["rust"], { nowTopics: [], interests: [interest("rust", 10)], nowMs: T0 });
    const b = scoreCard(["rust"], { nowTopics: [], interests: [], nowMs: T0 });
    expect(a.score).toBeGreaterThan(b.score);
  });

  it("discounts a stale interest by decay", () => {
    const fresh = scoreCard(["x"], { nowTopics: [], interests: [interest("x", 10, T0)], nowMs: T0 });
    const stale = scoreCard(["x"], { nowTopics: [], interests: [interest("x", 10, T0)], nowMs: T0 + 100 * DAY });
    expect(stale.score).toBeLessThan(fresh.score);
  });

  it("vetoes a card whose topic is in the veto set, regardless of other signals", () => {
    const r = scoreCard(["crypto"], {
      nowTopics: ["crypto"], interests: [interest("crypto", 10)], vetoTopics: new Set(["crypto"]), nowMs: T0,
    });
    expect(r.vetoed).toBe(true);
    expect(r.score).toBeLessThan(0);
  });

  it("weights the current task above recent interest by default", () => {
    const nowHit = scoreCard(["x"], { nowTopics: ["x"], interests: [], nowMs: T0 });
    const latelyHit = scoreCard(["x"], { nowTopics: [], interests: [interest("x", 1)], nowMs: T0 });
    expect(nowHit.score).toBeGreaterThan(latelyHit.score);
  });

  it("normalizes card topics (case / whitespace) before matching", () => {
    const r = scoreCard([" Rust "], { nowTopics: ["rust"], interests: [], nowMs: T0 });
    expect(r.score).toBeGreaterThan(0);
  });
});
