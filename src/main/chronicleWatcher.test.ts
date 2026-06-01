import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isLiveSummaryFile, latestSummaryStatus, listSummaryFiles, pickNewest, pickRecent, pickSince, summaryTimestampMs } from "./chronicleWatcher";

describe("chronicleWatcher helpers", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-chron-")); });

  function touch(name: string, content = "x") {
    const p = path.join(dir, name);
    fs.writeFileSync(p, content);
    return p;
  }

  it("listSummaryFiles only matches the timestamp pattern", () => {
    touch("2026-05-14T05-40-00-aBcD-10min-memory-summary.md");
    touch("not-a-summary.md");
    touch("2026-05-14T05-50-00-eFgH-10min-memory-summary.md");
    const files = listSummaryFiles(dir);
    expect(files).toHaveLength(2);
  });

  it("pickNewest returns lexicographically largest filename", () => {
    touch("2026-05-14T05-40-00-aBcD-10min-memory-summary.md");
    const newer = touch("2026-05-14T05-50-00-eFgH-10min-memory-summary.md");
    expect(pickNewest(dir)).toBe(newer);
  });

  it("reports latest summary freshness from mtime", () => {
    const newer = touch("2026-05-14T05-50-00-eFgH-10min-memory-summary.md");
    const now = new Date("2026-05-14T06:00:00.000Z").getTime();
    const mtime = new Date("2026-05-14T05:50:30.000Z");
    fs.utimesSync(newer, mtime, mtime);

    expect(latestSummaryStatus(dir, now, 10 * 60_000)).toMatchObject({
      file: "2026-05-14T05-50-00-eFgH-10min-memory-summary.md",
      mtime: "2026-05-14T05:50:30.000Z",
      ageSec: 570,
      fresh: true,
    });
    expect(latestSummaryStatus(dir, now, 5 * 60_000).fresh).toBe(false);
  });

  it("pickRecent returns last N sorted ascending", () => {
    touch("2026-05-14T05-30-00-x-10min-memory-summary.md");
    touch("2026-05-14T05-40-00-y-10min-memory-summary.md");
    touch("2026-05-14T05-50-00-z-10min-memory-summary.md");
    const recent = pickRecent(dir, 2);
    expect(recent.map(f => path.basename(f))).toEqual([
      "2026-05-14T05-40-00-y-10min-memory-summary.md",
      "2026-05-14T05-50-00-z-10min-memory-summary.md",
    ]);
  });

  it("summaryTimestampMs parses UTC time from summary filenames", () => {
    const ts = summaryTimestampMs("/x/2026-05-14T05-40-00-aBcD-10min-memory-summary.md");
    expect(new Date(ts ?? 0).toISOString()).toBe("2026-05-14T05:40:00.000Z");
  });

  it("isLiveSummaryFile rejects stale backfilled summaries", () => {
    const now = new Date("2026-05-14T08:40:00.000Z").getTime();
    expect(isLiveSummaryFile("/x/2026-05-14T08-20-00-aBcD-10min-memory-summary.md", now)).toBe(true);
    expect(isLiveSummaryFile("/x/2026-05-14T04-40-00-aBcD-10min-memory-summary.md", now)).toBe(false);
  });

  it("pickSince returns summaries newer than the last delivered card", () => {
    touch("2026-05-14T05-30-00-x-10min-memory-summary.md");
    touch("2026-05-14T05-40-00-y-10min-memory-summary.md");
    touch("2026-05-14T05-50-00-z-10min-memory-summary.md");
    const picked = pickSince(dir, "2026-05-14T05:35:00.000Z", 5);
    expect(picked.map(f => path.basename(f))).toEqual([
      "2026-05-14T05-40-00-y-10min-memory-summary.md",
      "2026-05-14T05-50-00-z-10min-memory-summary.md",
    ]);
  });
});
