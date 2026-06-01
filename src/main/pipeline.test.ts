import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Pipeline } from "./pipeline";
import { SceneStore } from "./sceneStore";
import { GoalsStore } from "./goalsStore";
import { FeedbackStore } from "./feedbackStore";
import { CardStore } from "./cardStore";
import type { RunAgentResult } from "./recommender";

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-pipe-"));
  const chron = path.join(root, "chron"); fs.mkdirSync(chron);
  const trig = path.join(chron, "2026-05-14T05-40-00-aa-10min-memory-summary.md");
  fs.writeFileSync(trig, "trigger body");
  fs.writeFileSync(path.join(root, "memory_summary.md"), "profile");
  fs.writeFileSync(path.join(root, "goals.md"), "goals");
  const scenes = new SceneStore(path.join(root, "scenes.json"));
  const goals = new GoalsStore(path.join(root, "goals.md"));
  const feedback = new FeedbackStore(path.join(root, "feedback.jsonl"));
  const cards = new CardStore(path.join(root, "cards.jsonl"));
  return { root, chron, trig, scenes, goals, feedback, cards };
}

const okResult = (url = "https://example.com/a", title = "P"): RunAgentResult => ({
  kind: "ok",
  rawStdout: "",
  response: {
    should_recommend: true, reasoning: "r",
    card: { title, summary: "s", url, why_relevant: "w", tags: ["t1"], source_type: "paper" },
  },
  telemetry: { durationSec: 1, costUsd: 0, webSearch: 0, webFetch: 0, numTurns: 1 },
});

describe("Pipeline.runOnce", () => {
  it("happy path produces a card", async () => {
    const env = setup();
    const onCard = vi.fn();
    const runAgent = vi.fn(async () => okResult());
    const pipe = new Pipeline({
      chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
      goalsFile: path.join(env.root, "goals.md"),
      scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
      runAgent, onCard, now: () => new Date("2026-05-14T05:41:00Z"),
    });
    const scene = env.scenes.list()[0];
    const r = await pipe.runOnce(scene, env.trig, { ignoreThrottle: true });
    expect(r.kind).toBe("card");
    expect(onCard).toHaveBeenCalledTimes(1);
    expect(env.cards.history(1)[0].title).toBe("P");
  });

  it("drops when URL was recommended within 48h", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      env.cards.add({
        id: "old", sceneId: "s", sceneName: "S",
        createdAt: new Date("2026-05-14T03:00:00Z").toISOString(),
        title: "old", summary: "", url: "https://example.com/a", whyRelevant: "",
        tags: [], sourceType: "paper", triggerSummaryFile: "x.md",
      });
      const onCard = vi.fn();
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent: async () => okResult("https://example.com/a"),
        onCard, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const r = await pipe.runOnce(env.scenes.list()[0], env.trig, { ignoreThrottle: true });
      expect(r.kind).toBe("dropped-duplicate");
      expect(onCard).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a duplicate external URL once and delivers the alternate", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      env.cards.add({
        id: "old", sceneId: "s", sceneName: "S",
        createdAt: new Date("2026-05-14T03:00:00Z").toISOString(),
        title: "old", summary: "", url: "https://example.com/a", whyRelevant: "",
        tags: [], sourceType: "paper", triggerSummaryFile: "x.md",
      });
      const onCard = vi.fn();
      const runAgent = vi
        .fn()
        .mockResolvedValueOnce(okResult("https://example.com/a", "Duplicate paper"))
        .mockResolvedValueOnce(okResult("https://example.com/b", "Fresh paper"));
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent, onCard, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const r = await pipe.runOnce(env.scenes.list()[0], env.trig, { ignoreThrottle: true });
      expect(r.kind).toBe("card");
      expect(runAgent).toHaveBeenCalledTimes(2);
      expect(runAgent.mock.calls[1][0].prompt).toContain("https://example.com/a");
      expect(env.cards.history(1)[0].title).toBe("Fresh paper");
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a previously delivered resource even outside the 48h URL window", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      env.cards.add({
        id: "old", sceneId: "scene-papers", sceneName: "论文灵感",
        createdAt: new Date("2026-03-01T03:00:00Z").toISOString(),
        title: "Old arXiv paper", summary: "", url: "https://arxiv.org/abs/2603.15039", whyRelevant: "",
        tags: [], sourceType: "paper", triggerSummaryFile: "x.md",
      });
      const runAgent = vi
        .fn()
        .mockResolvedValueOnce(okResult("https://arxiv.org/pdf/2603.15039v2.pdf", "Same arXiv paper"))
        .mockResolvedValueOnce(okResult("https://arxiv.org/abs/2605.00001", "Agentic Browser Memory"));
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent, onCard: () => {}, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const r = await pipe.runOnce(env.scenes.list()[0], env.trig, { ignoreThrottle: true });
      expect(r.kind).toBe("card");
      expect(runAgent).toHaveBeenCalledTimes(2);
      expect(env.cards.history(1)[0].url).toBe("https://arxiv.org/abs/2605.00001");
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops an external card whose title repeats already delivered content", async () => {
    const env = setup();
    env.cards.add({
      id: "old", sceneId: "scene-papers", sceneName: "论文灵感",
      createdAt: new Date("2026-03-01T03:00:00Z").toISOString(),
      title: "MemGUI-Bench：移动GUI记忆评测", summary: "", url: "https://arxiv.org/abs/2602.06075", whyRelevant: "",
      tags: [], sourceType: "paper", triggerSummaryFile: "x.md",
    });
    const runAgent = vi.fn(async () => okResult("https://example.com/different", "MemGUI-Bench：移动GUI记忆评测"));
    const pipe = new Pipeline({
      chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
      goalsFile: path.join(env.root, "goals.md"),
      scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
      runAgent, onCard: () => {}, now: () => new Date(),
    });
    const r = await pipe.runOnce(env.scenes.list()[0], env.trig, { ignoreThrottle: true });
    expect(r.kind).toBe("dropped-duplicate");
    expect(runAgent).toHaveBeenCalledTimes(2);
  });

  it("does not throttle a scene after duplicate retries fail without a card", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      env.cards.add({
        id: "old", sceneId: "s", sceneName: "S",
        createdAt: new Date("2026-05-14T03:00:00Z").toISOString(),
        title: "old", summary: "", url: "https://example.com/a", whyRelevant: "",
        tags: [], sourceType: "paper", triggerSummaryFile: "x.md",
      });
      const runAgent = vi
        .fn()
        .mockResolvedValueOnce(okResult("https://example.com/a", "Duplicate paper"))
        .mockResolvedValueOnce(okResult("https://example.com/a", "Duplicate again"))
        .mockResolvedValueOnce(okResult("https://example.com/c", "Fresh later"));
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent, onCard: () => {}, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const scene = env.scenes.list()[0];
      const first = await pipe.runOnce(scene, env.trig, { ignoreThrottle: true });
      expect(first.kind).toBe("dropped-duplicate");
      const second = await pipe.runOnce(scene, env.trig);
      expect(second.kind).toBe("card");
      expect(runAgent).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows current-task cards to reuse a workspace URL after the 12h cooldown", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      // Last use was >12h ago, so the cooldown has expired.
      env.cards.add({
        id: "old", sceneId: "scene-current-task", sceneName: "当前任务助攻",
        createdAt: new Date("2026-05-13T16:00:00Z").toISOString(),
        title: "Aside 交互动效收尾卡", summary: "", url: "http://localhost:5173/", whyRelevant: "",
        tags: [], sourceType: "other", triggerSummaryFile: "x.md",
      });
      const scene = {
        id: "scene-current-task",
        name: "当前任务助攻",
        prompt: "本地项目调试 / UI 动效优化",
        enabled: true,
        throttleMinutes: 10,
        dailyCap: 24,
      };
      const onCard = vi.fn();
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent: async () => okResult("http://localhost:5173/", "Aside 接口联调收尾卡"),
        onCard, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const r = await pipe.runOnce(scene, env.trig, { ignoreThrottle: true });
      expect(r.kind).toBe("card");
      expect(onCard).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a current-task workspace URL reused within the 12h cooldown even with a brand-new title", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      // Used only ~2h41m ago — inside the cooldown — so a fresh title must not rescue it.
      env.cards.add({
        id: "old", sceneId: "scene-current-task", sceneName: "当前任务助攻",
        createdAt: new Date("2026-05-14T03:00:00Z").toISOString(),
        title: "Aside 交互动效收尾卡", summary: "", url: "http://localhost:5173/", whyRelevant: "",
        tags: [], sourceType: "other", triggerSummaryFile: "x.md",
      });
      const scene = {
        id: "scene-current-task",
        name: "当前任务助攻",
        prompt: "本地项目调试 / UI 动效优化",
        enabled: true,
        throttleMinutes: 10,
        dailyCap: 24,
      };
      const onCard = vi.fn();
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent: async () => okResult("http://localhost:5173/", "完全不同的本地调试下一步卡"),
        onCard, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const r = await pipe.runOnce(scene, env.trig, { ignoreThrottle: true });
      expect(r.kind).toBe("dropped-duplicate");
      expect(onCard).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows current-task cards to reuse broad work entry URLs after the cooldown", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      env.cards.add({
        id: "old", sceneId: "scene-current-task", sceneName: "当前任务助攻",
        createdAt: new Date("2026-05-13T16:00:00Z").toISOString(),
        title: "Project doc follow-up card", summary: "", url: "https://docs.google.com/", whyRelevant: "",
        tags: [], sourceType: "other", triggerSummaryFile: "x.md",
      });
      const scene = {
        id: "scene-current-task",
        name: "当前任务助攻",
        prompt: "meeting / shared screen / docs archive",
        enabled: true,
        throttleMinutes: 10,
        dailyCap: 24,
      };
      const onCard = vi.fn();
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent: async () => okResult("https://docs.google.com/", "Project docs archive card"),
        onCard, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const r = await pipe.runOnce(scene, env.trig, { ignoreThrottle: true });
      expect(r.kind).toBe("card");
      expect(onCard).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a current-task card whose URL was disliked, even with a new title", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      env.feedback.append({
        cardId: "old", sceneId: "scene-current-task",
        at: new Date("2026-05-14T04:00:00Z").toISOString(),
        action: "disliked",
        cardSnapshot: {
          title: "Aside 交互动效验收卡",
          tags: ["Aside", "动效"],
          sourceType: "other",
          url: "http://localhost:5173/",
        },
      });
      const scene = {
        id: "scene-current-task",
        name: "当前任务助攻",
        prompt: "本地项目调试 / UI 动效优化",
        enabled: true,
        throttleMinutes: 10,
        dailyCap: 24,
      };
      const onCard = vi.fn();
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent: async () => okResult("http://localhost:5173/", "Aside 动效验收下一步"),
        onCard, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const r = await pipe.runOnce(scene, env.trig, { ignoreThrottle: true });
      expect(r.kind).toBe("dropped-blacklist");
      expect(onCard).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a card whose title is a near-duplicate of a disliked title", async () => {
    const env = setup();
    env.feedback.append({
      cardId: "old", sceneId: "scene-current-task",
      at: new Date().toISOString(),
      action: "disliked",
      cardSnapshot: {
        title: "Aside 本地回归核对卡",
        tags: ["Aside"],
        sourceType: "other",
        url: "http://localhost:5173/",
      },
    });
    const pipe = new Pipeline({
      chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
      goalsFile: path.join(env.root, "goals.md"),
      scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
      // Different exact string, different URL — only a near-duplicate title.
      runAgent: async () => okResult("https://docs.google.com/", "Aside 本地输出监控补查卡"),
      onCard: () => {}, now: () => new Date(),
    });
    const r = await pipe.runOnce(env.scenes.list()[0], env.trig, { ignoreThrottle: true });
    expect(r.kind).toBe("dropped-blacklist");
  });

  it("still drops current-task localhost URL when disliked title repeats exactly", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-14T05:41:00Z"));
    const env = setup();
    try {
      env.feedback.append({
        cardId: "old", sceneId: "scene-current-task",
        at: new Date("2026-05-14T04:00:00Z").toISOString(),
        action: "disliked",
        cardSnapshot: {
          title: "Aside 交互动效验收卡",
          tags: ["Aside", "动效"],
          sourceType: "other",
          url: "http://localhost:5173/",
        },
      });
      const scene = {
        id: "scene-current-task",
        name: "当前任务助攻",
        prompt: "本地项目调试 / UI 动效优化",
        enabled: true,
        throttleMinutes: 10,
        dailyCap: 24,
      };
      const onCard = vi.fn();
      const pipe = new Pipeline({
        chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
        goalsFile: path.join(env.root, "goals.md"),
        scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
        runAgent: async () => okResult("http://localhost:5173/", "Aside 交互动效验收卡"),
        onCard, now: () => new Date("2026-05-14T05:41:00Z"),
      });
      const r = await pipe.runOnce(scene, env.trig, { ignoreThrottle: true });
      expect(r.kind).toBe("dropped-blacklist");
      expect(onCard).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not hard-drop broad tags or partial title tokens from disliked cards", async () => {
    const env = setup();
    env.feedback.append({
      cardId: "c", sceneId: "s", at: new Date().toISOString(), action: "disliked",
      cardSnapshot: { title: "OpenAI Agent Survey", tags: ["OpenAI", "proactive-agent"], sourceType: "paper", url: "u" },
    });
    const pipe = new Pipeline({
      chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
      goalsFile: path.join(env.root, "goals.md"),
      scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
      runAgent: async () => ({
        ...okResult("https://example.com/q", "OpenAI ships agent workspace"),
        response: {
          should_recommend: true,
          reasoning: "r",
          card: {
            title: "OpenAI ships agent workspace",
            summary: "s",
            url: "https://example.com/q",
            why_relevant: "w",
            tags: ["OpenAI", "proactive-agent"],
            source_type: "news",
          },
        },
      }),
      onCard: () => {}, now: () => new Date(),
    });
    const r = await pipe.runOnce(env.scenes.list()[0], env.trig, { ignoreThrottle: true });
    expect(r.kind).toBe("card");
  });

  it("drops exact disliked URL", async () => {
    const env = setup();
    env.feedback.append({
      cardId: "c", sceneId: "s", at: new Date().toISOString(), action: "disliked",
      cardSnapshot: { title: "Exact thing", tags: ["OpenAI"], sourceType: "paper", url: "https://example.com/q" },
    });
    const pipe = new Pipeline({
      chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
      goalsFile: path.join(env.root, "goals.md"),
      scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
      runAgent: async () => okResult("https://example.com/q", "Different title"),
      onCard: () => {}, now: () => new Date(),
    });
    const r = await pipe.runOnce(env.scenes.list()[0], env.trig, { ignoreThrottle: true });
    expect(r.kind).toBe("dropped-blacklist");
  });

  it("respects throttle when not bypassed", async () => {
    const env = setup();
    const t1 = new Date("2026-05-14T05:41:00Z");
    const t2 = new Date("2026-05-14T05:50:00Z"); // 9 min later
    let now = t1;
    const pipe = new Pipeline({
      chronicleDir: env.chron, memorySummaryFile: path.join(env.root, "memory_summary.md"),
      goalsFile: path.join(env.root, "goals.md"),
      scenes: env.scenes, goals: env.goals, feedback: env.feedback, cards: env.cards,
      runAgent: async () => okResult(),
      onCard: () => {}, now: () => now,
    });
    const scene = env.scenes.list()[0];
    await pipe.runOnce(scene, env.trig, { ignoreThrottle: true });
    now = t2;
    const second = await pipe.runOnce(scene, env.trig);
    expect(second.kind).toBe("throttled");
  });
});
