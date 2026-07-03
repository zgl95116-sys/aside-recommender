import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SummaryCursorStore } from "./summaryCursor";

describe("SummaryCursorStore", () => {
  function makeStore() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-cursor-"));
    return new SummaryCursorStore(path.join(root, "summary-cursor.json"));
  }

  it("marks a summary as handled by basename", () => {
    const store = makeStore();
    store.mark("/tmp/2026-05-18T20-24-00-a-10min-memory-summary.md", new Date("2026-05-18T20:30:00Z"));
    expect(store.hasHandled("/other/2026-05-18T20-24-00-a-10min-memory-summary.md")).toBe(true);
  });

  it("treats older timestamped summaries as handled once a newer cursor exists", () => {
    const store = makeStore();
    store.mark("/tmp/2026-05-18T20-34-00-b-10min-memory-summary.md", new Date("2026-05-18T20:40:00Z"));

    expect(store.hasHandled("/tmp/2026-05-18T20-24-00-a-10min-memory-summary.md")).toBe(true);
  });

  it("does not move the cursor backward for delayed older summaries", () => {
    const store = makeStore();
    store.mark("/tmp/2026-05-18T20-34-00-b-10min-memory-summary.md", new Date("2026-05-18T20:40:00Z"));
    store.mark("/tmp/2026-05-18T20-24-00-a-10min-memory-summary.md", new Date("2026-05-18T20:41:00Z"));

    expect(store.read()).toEqual({
      lastProcessedSummaryFile: "2026-05-18T20-34-00-b-10min-memory-summary.md",
      updatedAt: "2026-05-18T20:40:00.000Z",
    });
  });

  it("treats recent cards from the same trigger summary as already handled", () => {
    const store = makeStore();
    expect(store.hasHandled("/tmp/trigger.md", [{ triggerSummaryFile: "trigger.md" }])).toBe(true);
  });

  it("returns false when the cursor file is missing and cards do not match", () => {
    const store = makeStore();
    expect(store.hasHandled("/tmp/trigger.md", [{ triggerSummaryFile: "other.md" }])).toBe(false);
  });
});
