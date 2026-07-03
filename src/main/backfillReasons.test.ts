import { describe, it, expect } from "vitest";
import { needsBackfill, withInferredCode } from "./backfillReasons";
import type { Feedback } from "@shared/types";

function disliked(over: Partial<Feedback> = {}): Feedback {
  return {
    cardId: "c", sceneId: "s", at: "2026-06-01T00:00:00Z", action: "disliked",
    cardSnapshot: { title: "t", tags: [], sourceType: "news", url: "u" },
    ...over,
  };
}

describe("needsBackfill", () => {
  it("is true for a disliked card with free text but no code", () => {
    expect(needsBackfill(disliked({ reason: "太泛了" }))).toBe(true);
  });

  it("is false when a reasonCode already exists (never overwrite a user pick)", () => {
    expect(needsBackfill(disliked({ reason: "太泛了", reasonCode: "irrelevant" }))).toBe(false);
  });

  it("is false when there is no free text to classify", () => {
    expect(needsBackfill(disliked({ reason: "   " }))).toBe(false);
    expect(needsBackfill(disliked({}))).toBe(false);
  });

  it("is false for non-dislike feedback", () => {
    expect(needsBackfill(disliked({ action: "opened", reason: "x" }))).toBe(false);
  });
});

describe("withInferredCode", () => {
  it("sets the code and marks the source as inferred", () => {
    const out = withInferredCode(disliked({ reason: "推过了" }), "duplicate");
    expect(out.reasonCode).toBe("duplicate");
    expect(out.reasonSource).toBe("inferred");
  });

  it("preserves the other fields untouched", () => {
    const out = withInferredCode(disliked({ reason: "推过了" }), "duplicate");
    expect(out.cardId).toBe("c");
    expect(out.reason).toBe("推过了");
    expect(out.cardSnapshot.title).toBe("t");
  });
});
