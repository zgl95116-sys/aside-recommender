import { describe, it, expect } from "vitest";
import { buildChatFirstPrompt, buildChatFreshnessBlock } from "./prompts";
import type { ChatContext } from "./chatContext";
import type { Card } from "@shared/types";

const card = (over: Partial<Card> = {}): Card => ({
  id: "c1", sceneId: "s", sceneName: "AI 前沿", createdAt: "2026-07-02T09:41:00Z",
  title: "Some Paper", summary: "sum", url: "https://x.com/p", whyRelevant: "one-liner why",
  tags: ["agent"], sourceType: "paper", triggerSummaryFile: "t.md",
  agentReasoning: "the full original reasoning", ...over,
});

const ctx = (over: Partial<ChatContext> = {}): ChatContext => ({
  card: card(), triggerSummary: { file: "t.md", content: "trigger text" },
  recentSummaries: [{ file: "r.md", content: "recent text" }],
  memoryText: "## 当前在做什么 (NOW)\n- 在做：eval", longTermProfile: "profile",
  goals: "goals", latestSummaryFile: "r.md", ...over,
});

describe("buildChatFirstPrompt", () => {
  it("embeds card, full reasoning, trigger, recents, memory and the question", () => {
    const p = buildChatFirstPrompt(ctx(), "这篇和我的评测工作有什么关系？");
    expect(p).toContain("Some Paper");
    expect(p).toContain("the full original reasoning");
    expect(p).toContain("trigger text");
    expect(p).toContain("recent text");
    expect(p).toContain("当前在做什么");
    expect(p).toContain("这篇和我的评测工作有什么关系？");
  });

  it("falls back to whyRelevant when agentReasoning is absent (old cards)", () => {
    const p = buildChatFirstPrompt(ctx({ card: card({ agentReasoning: undefined }) }), "q");
    expect(p).toContain("one-liner why");
  });

  it("marks an expired trigger summary instead of omitting the section", () => {
    const p = buildChatFirstPrompt(ctx({ triggerSummary: null }), "q");
    expect(p).toContain("原始触发摘要已过期");
  });

  it("includes the prior transcript only when rebuilding a lost session", () => {
    expect(buildChatFirstPrompt(ctx(), "q")).not.toContain("此前的对话");
    const p = buildChatFirstPrompt(ctx(), "q", "用户: q1\n\n你: a1");
    expect(p).toContain("此前的对话");
    expect(p).toContain("用户: q1");
  });
});

describe("buildChatFreshnessBlock", () => {
  it("wraps the latest summary in an update marker", () => {
    const b = buildChatFreshnessBlock({ file: "new.md", content: "now doing X" });
    expect(b).toContain("[上下文更新]");
    expect(b).toContain("new.md");
    expect(b).toContain("now doing X");
  });
});
