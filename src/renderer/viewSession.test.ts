import { describe, it, expect } from "vitest";
import { deriveViewTarget, ViewSessionTracker, VIEW_MIN_MS, VIEW_SESSION_CAP_MS } from "./viewSession";
import type { Card } from "../shared/types";

function card(id: string): Card {
  return {
    id, sceneId: "s", sceneName: "n", createdAt: "2026-06-01T08:00:00Z",
    title: `t-${id}`, summary: "s", url: "https://e.com", whyRelevant: "w",
    tags: [], sourceType: "news", triggerSummaryFile: "f.md",
  };
}

describe("deriveViewTarget", () => {
  const cards = [card("a"), card("b")];

  it("targets the hovered card's preview when idle", () => {
    expect(deriveViewTarget("idle", 1, 0, false, cards)).toEqual({ cardId: "b", surface: "preview" });
  });

  it("targets the focused card's panel when expanded", () => {
    expect(deriveViewTarget("expanded", null, 0, false, cards)).toEqual({ cardId: "a", surface: "panel" });
  });

  it("is null while the panel is closing, in settings, or with no hover", () => {
    expect(deriveViewTarget("expanded", null, 0, true, cards)).toBeNull();
    expect(deriveViewTarget("settings", null, 0, false, cards)).toBeNull();
    expect(deriveViewTarget("idle", null, 0, false, cards)).toBeNull();
  });
});

describe("ViewSessionTracker", () => {
  it("flushes the previous session when the target changes", () => {
    const t = new ViewSessionTracker();
    expect(t.update({ cardId: "a", surface: "preview" }, 0)).toBeNull();
    const flush = t.update({ cardId: "b", surface: "preview" }, 2000);
    expect(flush).toEqual({ cardId: "a", surface: "preview", ms: 2000 });
  });

  it("drops blips shorter than VIEW_MIN_MS", () => {
    const t = new ViewSessionTracker();
    t.update({ cardId: "a", surface: "preview" }, 0);
    expect(t.update(null, VIEW_MIN_MS - 1)).toBeNull();
  });

  it("caps a single session at VIEW_SESSION_CAP_MS", () => {
    const t = new ViewSessionTracker();
    t.update({ cardId: "a", surface: "panel" }, 0);
    const flush = t.end(VIEW_SESSION_CAP_MS * 3);
    expect(flush?.ms).toBe(VIEW_SESSION_CAP_MS);
  });

  it("treats a surface change on the same card as a new session", () => {
    const t = new ViewSessionTracker();
    t.update({ cardId: "a", surface: "preview" }, 0);
    const flush = t.update({ cardId: "a", surface: "panel" }, 1500);
    expect(flush).toEqual({ cardId: "a", surface: "preview", ms: 1500 });
  });

  it("keeps accumulating while the target is unchanged", () => {
    const t = new ViewSessionTracker();
    t.update({ cardId: "a", surface: "panel" }, 0);
    expect(t.update({ cardId: "a", surface: "panel" }, 5000)).toBeNull();
    expect(t.end(9000)?.ms).toBe(9000);
  });

  it("returns null from end() when no session is in flight", () => {
    const t = new ViewSessionTracker();
    expect(t.end(1000)).toBeNull();
  });
});
