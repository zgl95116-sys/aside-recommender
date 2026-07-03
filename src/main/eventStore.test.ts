import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventStore, viewMsByCard } from "./eventStore";
import type { CardViewEvent } from "@shared/types";

function ev(cardId: string, ms: number, at = "2026-06-01T08:00:00Z", surface: CardViewEvent["surface"] = "preview"): CardViewEvent {
  return { type: "viewed", cardId, sceneId: "scene-x", at, ms, surface };
}

describe("EventStore", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-ev-")); });

  it("append + all round-trips JSONL", () => {
    const store = new EventStore(path.join(dir, "events.jsonl"));
    store.append(ev("1", 1200));
    store.append(ev("2", 9000, "2026-06-01T08:05:00Z", "panel"));
    const all = store.all();
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ cardId: "2", ms: 9000, surface: "panel" });
  });

  it("skips corrupt lines instead of failing the whole read", () => {
    const f = path.join(dir, "events.jsonl");
    const store = new EventStore(f);
    store.append(ev("1", 1200));
    fs.appendFileSync(f, "{corrupt\n");
    store.append(ev("2", 500));
    expect(store.all().map(e => e.cardId)).toEqual(["1", "2"]);
  });

  it("tolerates a missing file by creating it empty", () => {
    const store = new EventStore(path.join(dir, "nested", "events.jsonl"));
    expect(store.all()).toEqual([]);
  });
});

describe("viewMsByCard", () => {
  it("sums ms per card, filtered by sinceMs", () => {
    const events = [
      ev("a", 1000, "2026-06-01T08:00:00Z"),
      ev("a", 2000, "2026-06-02T08:00:00Z"),
      ev("b", 500, "2026-06-02T09:00:00Z"),
    ];
    const m = viewMsByCard(events, Date.parse("2026-06-02T00:00:00Z"));
    expect(m.get("a")).toBe(2000);
    expect(m.get("b")).toBe(500);
  });
});
