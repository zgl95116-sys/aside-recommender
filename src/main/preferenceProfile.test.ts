import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPreferenceProfile, PreferenceProfileStore } from "./preferenceProfile";
import type { Card, Feedback } from "@shared/types";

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

function feedback(cardId: string, action: Feedback["action"], title: string): Feedback {
  return {
    cardId,
    sceneId: "s",
    at: "2026-06-01T08:10:00Z",
    action,
    cardSnapshot: { title, tags: ["AI"], sourceType: "news", url: `https://example.com/${cardId}` },
  };
}

describe("preferenceProfile", () => {
  it("summarizes open/dislike, eval ratio, and Chronicle dwell signals", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pref-"));
    const chron = path.join(root, "chron"); fs.mkdirSync(chron);
    fs.writeFileSync(path.join(chron, "2026-06-01T07-50-00-aa-10min-memory-summary.md"), "Aside 推荐页面停留，正在看 OpenAI 发布");
    fs.writeFileSync(path.join(chron, "2026-06-01T08-00-00-aa-10min-memory-summary.md"), "用户打开 Aside，卡片标题 OpenAI 发布");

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
    expect(out).toContain("OpenAI 发布");
    expect(out).toContain("roughly 20 minutes");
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
    expect(text.length).toBeLessThan(2_900);
  });
});
