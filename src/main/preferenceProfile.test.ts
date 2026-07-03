import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPreferenceProfile, PreferenceProfileStore } from "./preferenceProfile";
import type { Card, ChatTurn, Feedback } from "@shared/types";

function card(id: string, title: string, sceneName = "新闻推荐", when = "2026-06-01T08:00:00Z"): Card {
  return {
    id,
    sceneId: `scene-${sceneName}`,
    sceneName,
    createdAt: when,
    title,
    summary: title,
    url: `https://example.com/${id}`,
    whyRelevant: "w",
    tags: sceneName === "论文灵感" ? ["eval"] : ["AI"],
    sourceType: sceneName === "论文灵感" ? "paper" : "news",
    triggerSummaryFile: "f.md",
  };
}

function feedback(cardId: string, action: Feedback["action"], title: string, reasonCode?: Feedback["reasonCode"]): Feedback {
  return {
    cardId,
    sceneId: "s",
    at: "2026-06-01T08:10:00Z",
    action,
    reasonCode,
    cardSnapshot: { title, tags: ["AI"], sourceType: "news", url: `https://example.com/${cardId}` },
  };
}

describe("preferenceProfile", () => {
  it("summarizes open/dislike, eval ratio, and open-outcome tiers", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pref-"));
    const chron = path.join(root, "chron"); fs.mkdirSync(chron);
    // Two post-open summaries showing the opened page's domain → sustained.
    fs.writeFileSync(path.join(chron, "2026-06-01T08-15-00-aa-10min-memory-summary.md"), "用户在读 example.com/1 上的 OpenAI 文章");
    fs.writeFileSync(path.join(chron, "2026-06-01T08-25-00-aa-10min-memory-summary.md"), "仍在 example.com/1 阅读并记笔记");

    const cards = [
      card("1", "OpenAI 发布"),
      card("2", "GUI 评测 benchmark", "论文灵感"),
      card("3", "Agent 产品动态"),
    ];
    const out = buildPreferenceProfile({
      cards,
      feedback: [feedback("1", "opened", "OpenAI 发布"), feedback("2", "disliked", "GUI 评测 benchmark")],
      chronicleDir: chron,
      now: new Date("2026-06-01T09:00:00Z"),
    });

    expect(out).toContain("Aside Preference Profile");
    expect(out).toContain("eval-ish");
    expect(out).toContain("Opened cards: 1/3");
    expect(out).toContain("Disliked cards: 1/3");
    expect(out).toContain("GUI 评测 benchmark");
    expect(out).toContain("Effective opens");
    expect(out).toContain("OpenAI 发布");
  });

  it("separates hollow opens and reports coverage gaps neutrally", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pref-hollow-"));
    const chron = path.join(root, "chron"); fs.mkdirSync(chron);
    // Post-open summary exists but never mentions the page → hollow.
    fs.writeFileSync(path.join(chron, "2026-06-01T08-15-00-aa-10min-memory-summary.md"), "用户切回 IDE 写代码");

    const out = buildPreferenceProfile({
      cards: [card("1", "标题党大新闻")],
      feedback: [feedback("1", "opened", "标题党大新闻")],
      chronicleDir: chron,
      now: new Date("2026-06-01T09:00:00Z"),
    });
    expect(out).toContain("Hollow opens");
    expect(out).toContain("标题党大新闻");
  });

  it("lists browsed-but-passed cards from view events and counts skips", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pref-view-"));
    const chron = path.join(root, "chron"); fs.mkdirSync(chron);

    const cards = [card("1", "看过没点的长文"), card("2", "被跳过的卡")];
    const out = buildPreferenceProfile({
      cards,
      feedback: [feedback("2", "skipped", "被跳过的卡")],
      events: [
        { type: "viewed", cardId: "1", sceneId: "s", at: "2026-06-01T08:30:00Z", ms: 9000, surface: "panel" },
      ],
      chronicleDir: chron,
      now: new Date("2026-06-01T09:00:00Z"),
    });
    expect(out).toContain("Browsed but passed");
    expect(out).toContain("看过没点的长文");
    expect(out).toContain("Skipped cards (explicit pass): 1");
  });

  it("breaks down dislike reasons and adds routed rule lines", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pref-reasons-"));
    const chron = path.join(root, "chron"); fs.mkdirSync(chron);
    const out = buildPreferenceProfile({
      cards: [card("1", "时机不对的卡"), card("2", "太泛的卡"), card("3", "不相关的卡")],
      feedback: [
        feedback("1", "disliked", "时机不对的卡", "bad-timing"),
        feedback("2", "disliked", "太泛的卡", "too-generic"),
        feedback("3", "disliked", "不相关的卡", "irrelevant"),
      ],
      chronicleDir: chron,
      now: new Date("2026-06-01T09:00:00Z"),
    });
    expect(out).toContain("Dislike reasons (14d): duplicate 0, irrelevant 1, bad-timing 1, too-generic 1, unspecified 0.");
    expect(out).toContain("irrelevant: 不相关的卡");
    expect(out).toContain("not content negatives");
    expect(out).toContain("specificity bar");
  });

  it("refresh writes the profile file only from compact facts", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pref-store-"));
    const file = path.join(root, "preference-profile.md");
    const chron = path.join(root, "chron"); fs.mkdirSync(chron);
    const store = new PreferenceProfileStore(file);
    const text = store.refresh({
      cards: [card("1", "AI 前沿新闻")],
      feedback: [feedback("1", "opened", "AI 前沿新闻")],
      chronicleDir: chron,
      now: new Date("2026-06-01T09:00:00Z"),
    });

    expect(fs.readFileSync(file, "utf8")).toBe(text);
    expect(text.length).toBeLessThan(5_200);
  });

  it("includes chat follow-up signals when user turns are provided", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pref-chat-"));
    const chron = path.join(root, "chron"); fs.mkdirSync(chron);
    const cards = [
      card("1", "Agent 框架落地实践"),
      card("2", "评测新基准"),
      card("3", "没被追问的卡"),
    ];
    const chatTurns: ChatTurn[] = [
      { cardId: "1", at: "2026-06-01T08:30:00Z", role: "user", text: "这个怎么落地实现？" },
      { cardId: "1", at: "2026-06-01T08:31:00Z", role: "assistant", text: "可以这样…", engine: "codex", sessionId: "s1" },
      { cardId: "1", at: "2026-06-01T08:35:00Z", role: "user", text: "和 LangGraph 如何对比？区别在哪？" },
      { cardId: "2", at: "2026-06-01T08:40:00Z", role: "user", text: "为什么这个基准重要？底层原理是什么？" },
      { cardId: "2", at: "2026-06-01T08:42:00Z", role: "assistant", text: "因为…", engine: "codex", sessionId: "s2" },
      { cardId: "2", at: "2026-06-01T08:43:00Z", role: "user", text: "为啥要关心这个？原因是？" },
      { cardId: "2", at: "2026-06-01T08:45:00Z", role: "user", text: "怎么上手实践？" },
      { cardId: "1", at: "2026-06-01T08:50:00Z", role: "user", text: "相比 CrewAI 有什么优势？" },
    ];
    const out = buildPreferenceProfile({
      cards,
      feedback: [],
      chatTurns,
      chronicleDir: chron,
      now: new Date("2026-06-01T09:00:00Z"),
    });
    expect(out).toContain("追问互动");
    expect(out).toContain("Cards followed up on: 2/3");
    expect(out).toContain("Agent 框架落地实践");
    expect(out).toContain("stronger positive signal");
    expect(out).toContain("implementation-focused");
    expect(out).toContain("comparison-oriented");
    expect(out).toContain("first-principles curious");
    expect(out).toContain("chat follow-ups should be weighted higher");
  });

  it("omits chat-style signals when no user turns exist", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pref-nochat-"));
    const chron = path.join(root, "chron"); fs.mkdirSync(chron);
    const out = buildPreferenceProfile({
      cards: [card("1", "普通卡")],
      feedback: [],
      chronicleDir: chron,
      now: new Date("2026-06-01T09:00:00Z"),
    });
    expect(out).toContain("追问互动");
    expect(out).toContain("Cards followed up on: 0/1");
    expect(out).not.toContain("implementation-focused");
    expect(out).not.toContain("stronger positive signal");
  });
});
