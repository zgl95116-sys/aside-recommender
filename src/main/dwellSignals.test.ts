import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyzeOpenDwell } from "./dwellSignals";
import type { Feedback } from "@shared/types";

function open(cardId: string, at: string, url: string, title: string): Feedback {
  return {
    cardId, sceneId: "scene-x", at, action: "opened",
    cardSnapshot: { title, tags: [], sourceType: "news", url },
  };
}

function writeSummary(dir: string, hhmm: string, text: string) {
  fs.writeFileSync(path.join(dir, `2026-06-01T${hhmm}-00-aa-10min-memory-summary.md`), text);
}

describe("analyzeOpenDwell", () => {
  let chron: string;
  const now = new Date("2026-06-01T12:00:00Z");
  beforeEach(() => { chron = fs.mkdtempSync(path.join(os.tmpdir(), "aside-dwell-")); });

  it("tiers sustained when the page domain appears in 2+ post-open summaries", () => {
    writeSummary(chron, "08-10", "用户在读 simonwillison.net 上关于 agent 的文章");
    writeSummary(chron, "08-20", "继续阅读 simonwillison.net 的长文并做笔记");
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://simonwillison.net/2026/agents", "Agent 长文")],
      chronicleDir: chron, now,
    });
    expect(o.tier).toBe("sustained");
    expect(o.hits).toBe(2);
  });

  it("tiers none (hollow open) when post-open summaries never mention the page", () => {
    writeSummary(chron, "08-10", "用户切回 IDE 写代码，终端在跑测试");
    writeSummary(chron, "08-20", "继续写代码");
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://simonwillison.net/2026/agents", "Agent 长文")],
      chronicleDir: chron, now,
    });
    expect(o.tier).toBe("none");
  });

  it("tiers unknown when there is no Chronicle coverage in the window", () => {
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://simonwillison.net/x", "Agent 长文")],
      chronicleDir: chron, now,
    });
    expect(o.tier).toBe("unknown");
  });

  it("tiers unknown (not hollow none) when the first post-open summary lands long after the open", () => {
    // Chronicle was not running when the user clicked; its first summary only
    // appears 30min later. A miss here means "Chronicle wasn't watching", not
    // "the user bounced" — so it must not count as a hollow open.
    writeSummary(chron, "08-35", "用户切回 IDE 写代码，终端在跑测试");
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://simonwillison.net/2026/agents", "Agent 长文")],
      chronicleDir: chron, now,
    });
    expect(o.tier).toBe("unknown");
  });

  it("still tiers sustained when summaries arrive late but do show the page", () => {
    // Late coverage gap only downgrades misses — real on-screen evidence stands.
    writeSummary(chron, "08-35", "用户在读 simonwillison.net 的长文");
    writeSummary(chron, "08-39", "还在 simonwillison.net 上做笔记");
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://simonwillison.net/2026/agents", "Agent 长文")],
      chronicleDir: chron, now,
    });
    expect(o.tier).toBe("sustained");
  });

  it("ignores summaries outside the post-open window", () => {
    writeSummary(chron, "08-00", "之前就在看 simonwillison.net");   // before the open
    writeSummary(chron, "09-30", "很久之后又看 simonwillison.net"); // > 35min after
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://simonwillison.net/x", "Agent 长文")],
      chronicleDir: chron, now,
    });
    // Both files fall outside (openAt, openAt+35min] → empty window → unknown.
    expect(o.tier).toBe("unknown");
  });

  it("requires a path segment for common hosts like github.com", () => {
    writeSummary(chron, "08-10", "屏幕上有 github.com 的某个页面");
    writeSummary(chron, "08-20", "用户在看 github.com 的 aside-recommender 仓库");
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://github.com/aside-recommender/app", "Aside 开源仓库")],
      chronicleDir: chron, now,
    });
    expect(o.tier).toBe("brief");
    expect(o.hits).toBe(1);
  });

  it("discounts title-only matches when the summary shows Aside's own UI", () => {
    writeSummary(chron, "08-10", "Aside 推荐面板可见，卡片标题：智能体评测基准全解析");
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://eval-blog.dev/post", "智能体评测基准全解析")],
      chronicleDir: chron, now,
    });
    expect(o.tier).toBe("none");
  });

  it("counts a title match in a non-Aside summary as evidence", () => {
    writeSummary(chron, "08-10", "用户在浏览器里读《智能体评测基准全解析》一文");
    const [o] = analyzeOpenDwell({
      feedback: [open("1", "2026-06-01T08:05:00Z", "https://eval-blog.dev/post", "智能体评测基准全解析")],
      chronicleDir: chron, now,
    });
    expect(o.tier).toBe("brief");
  });

  it("honors lookbackDays and maxOpens overrides", () => {
    writeSummary(chron, "08-10", "在读 niche-blog.dev 的文章");
    const opens = [
      open("old", "2026-05-01T08:05:00Z", "https://a.dev/x", "旧文章"),
      open("new", "2026-06-01T08:05:00Z", "https://niche-blog.dev/p", "新文章"),
    ];
    const out = analyzeOpenDwell({ feedback: opens, chronicleDir: chron, now, lookbackDays: 60 });
    expect(out).toHaveLength(2); // 60d lookback now includes the May open
    const capped = analyzeOpenDwell({ feedback: opens, chronicleDir: chron, now, lookbackDays: 60, maxOpens: 1 });
    expect(capped).toHaveLength(1);
    expect(capped[0].cardId).toBe("new"); // slice keeps the most recent opens
  });

  it("drops opens older than the lookback window", () => {
    const out = analyzeOpenDwell({
      feedback: [open("1", "2026-05-01T08:05:00Z", "https://a.dev/x", "旧文章")],
      chronicleDir: chron, now,
    });
    expect(out).toEqual([]);
  });
});
