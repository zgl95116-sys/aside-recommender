import { describe, expect, it } from "vitest";
import { selectScenes } from "./metaSelector";
import type { RunAgentOpts, RunAgentResult } from "./recommender";

const telemetry = { durationSec: 0, costUsd: null, webSearch: null, webFetch: null, numTurns: null };

describe("metaSelector", () => {
  it("falls back to current-task when meta is over-conservative during active local work", async () => {
    const runAgent = async (_opts: RunAgentOpts): Promise<RunAgentResult> => ({
      kind: "ok",
      response: { should_recommend: false, reasoning: "deep work", card: null },
      rawStdout: JSON.stringify({
        reasoning: "当前在本地做 Aside UI/交互实现，属于深度工作态，不适合外部内容打断",
        fire: [],
      }),
      telemetry,
    });

    const selection = await selectScenes({
      candidates: [
        {
          id: "scene-current-task",
          name: "当前任务助攻",
          prompt: "本地项目调试 / 发布检查 / UI 动效优化",
          enabled: true,
          throttleMinutes: 10,
          dailyCap: 24,
        },
        {
          id: "scene-papers",
          name: "论文灵感",
          prompt: "论文",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
      ],
      longTermProfile: "",
      goals: "",
      recentCards: [],
      recentSummariesTail: "用户正在改 本地 Aside renderer 动画。",
      triggerSummary: "屏幕显示 localhost:5173，正在优化 UI 动效和交互进入/退出效果。",
      runAgent,
    });

    expect(selection.fire).toEqual(["scene-current-task"]);
  });

  it("does not fall back when meta explicitly asks to stay quiet", async () => {
    const runAgent = async (_opts: RunAgentOpts): Promise<RunAgentResult> => ({
      kind: "ok",
      response: { should_recommend: false, reasoning: "quiet", card: null },
      rawStdout: JSON.stringify({
        reasoning: "当前处于 Feishu 直播通话/协作场景，按规则不打断，先不推卡。",
        fire: [],
      }),
      telemetry,
    });

    const selection = await selectScenes({
      candidates: [
        {
          id: "scene-current-task",
          name: "当前任务助攻",
          prompt: "本地项目调试 / 发布检查 / UI 动效优化",
          enabled: true,
          throttleMinutes: 10,
          dailyCap: 24,
        },
        {
          id: "scene-papers",
          name: "论文灵感",
          prompt: "论文",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
      ],
      longTermProfile: "",
      goals: "",
      recentCards: [],
      recentSummariesTail: "用户正在会议中讨论手机助手数据生产。",
      triggerSummary: "屏幕显示Zoom 会议，主题是项目数据生产对齐，同时还开着 docs.google.com。",
      runAgent,
    });

    expect(selection.fire).toEqual([]);
  });

  it("does not fall back when meta says the repeated task card has low value", async () => {
    const runAgent = async (_opts: RunAgentOpts): Promise<RunAgentResult> => ({
      kind: "ok",
      response: { should_recommend: false, reasoning: "low value", card: null },
      rawStdout: JSON.stringify({
        reasoning: "用户还在持续做评测/UT反馈收口，且最近 20 分钟内已连续推过同类“当前任务助攻”卡，重复价值偏低；当前没有足够新的外部信号值得插卡。",
        fire: [],
      }),
      telemetry,
    });

    const selection = await selectScenes({
      candidates: [
        {
          id: "scene-current-task",
          name: "当前任务助攻",
          prompt: "本地项目调试 / 发布检查 / UI 动效优化",
          enabled: true,
          throttleMinutes: 10,
          dailyCap: 24,
        },
        {
          id: "scene-papers",
          name: "论文灵感",
          prompt: "论文",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
      ],
      longTermProfile: "",
      goals: "",
      recentCards: [],
      recentSummariesTail: "用户正在做合版模型评测和 UT 反馈收口。",
      triggerSummary: "屏幕显示 docs.google.com，正在继续核对评测表格。",
      runAgent,
    });

    expect(selection.fire).toEqual([]);
  });

  it("does not fall back when meta says a meeting should not be interrupted", async () => {
    const runAgent = async (_opts: RunAgentOpts): Promise<RunAgentResult> => ({
      kind: "ok",
      response: { should_recommend: false, reasoning: "meeting", card: null },
      rawStdout: JSON.stringify({
        reasoning: "当前在Zoom 会议里讨论多设备 Agent Harness 和评测流程，属于高专注会议态，不适合插入侧边卡打断。",
        fire: [],
      }),
      telemetry,
    });

    const selection = await selectScenes({
      candidates: [
        {
          id: "scene-current-task",
          name: "当前任务助攻",
          prompt: "本地项目调试 / 发布检查 / UI 动效优化",
          enabled: true,
          throttleMinutes: 10,
          dailyCap: 24,
        },
        {
          id: "scene-papers",
          name: "论文灵感",
          prompt: "论文",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
      ],
      longTermProfile: "",
      goals: "",
      recentCards: [],
      recentSummariesTail: "用户正在Zoom 会议里讨论 Agent Harness。",
      triggerSummary: "屏幕显示Zoom 会议，同时开着 docs.google.com 文档。",
      runAgent,
    });

    expect(selection.fire).toEqual([]);
  });

  it("does not fall back for concise no-push meeting wording", async () => {
    const runAgent = async (_opts: RunAgentOpts): Promise<RunAgentResult> => ({
      kind: "ok",
      response: { should_recommend: false, reasoning: "meeting no push", card: null },
      rawStdout: JSON.stringify({
        reasoning: "正在 Zoom 会议里看地理位置专项评测，属于不适合打断的场景，先不推。",
        fire: [],
      }),
      telemetry,
    });

    const selection = await selectScenes({
      candidates: [
        {
          id: "scene-current-task",
          name: "当前任务助攻",
          prompt: "本地项目调试 / 发布检查 / UI 动效优化",
          enabled: true,
          throttleMinutes: 10,
          dailyCap: 24,
        },
        {
          id: "scene-papers",
          name: "论文灵感",
          prompt: "论文",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
      ],
      longTermProfile: "",
      goals: "",
      recentCards: [],
      recentSummariesTail: "用户正在 Zoom 会议中看专项评测。",
      triggerSummary: "屏幕显示 Zoom 会议和地理位置专项评测文档。",
      runAgent,
    });

    expect(selection.fire).toEqual([]);
  });

  it("nudges eval-heavy selections toward frontier news when recent cards are eval-heavy", async () => {
    const runAgent = async (_opts: RunAgentOpts): Promise<RunAgentResult> => ({
      kind: "ok",
      response: { should_recommend: false, reasoning: "paper", card: null },
      rawStdout: JSON.stringify({
        reasoning: "用户在看评测材料，选择论文补充。",
        fire: ["scene-papers"],
      }),
      telemetry,
    });

    const selection = await selectScenes({
      candidates: [
        {
          id: "scene-papers",
          name: "论文灵感",
          prompt: "前沿论文，包含 benchmark / eval",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
        {
          id: "scene-news",
          name: "AI前沿新闻",
          prompt: "新闻 / 产品 / 模型发布 / Agent 前沿动态",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
      ],
      longTermProfile: "",
      goals: "",
      recentCards: [
        { sceneName: "论文灵感", title: "Mobile GUI benchmark", at: "2026-06-01T04:00:00Z", tags: ["eval"] },
        { sceneName: "深度文章", title: "LLM judge rubric", at: "2026-06-01T04:20:00Z", tags: ["judge"] },
      ],
      recentSummariesTail: "用户连续在看评测表、judge 和 rubric。",
      triggerSummary: "屏幕显示评测集和打标结果。",
      runAgent,
      maxFire: 1,
    });

    expect(selection.fire).toEqual(["scene-news"]);
  });

  it("replaces one eval-heavy slot with frontier news while preserving current-task support", async () => {
    const runAgent = async (_opts: RunAgentOpts): Promise<RunAgentResult> => ({
      kind: "ok",
      response: { should_recommend: false, reasoning: "task plus eval", card: null },
      rawStdout: JSON.stringify({
        reasoning: "当前既在改本地 Aside，也在看评测材料。",
        fire: ["scene-current-task", "scene-eval"],
      }),
      telemetry,
    });

    const selection = await selectScenes({
      candidates: [
        {
          id: "scene-current-task",
          name: "当前任务助攻",
          prompt: "本地项目调试 / 发布检查 / UI 动效优化",
          enabled: true,
          throttleMinutes: 10,
          dailyCap: 24,
        },
        {
          id: "scene-eval",
          name: "评测洞察",
          prompt: "评测 / benchmark / judge / rubric 相关补充",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
        {
          id: "scene-news",
          name: "AI前沿新闻",
          prompt: "新闻 / 产品 / 模型发布 / Agent 前沿动态",
          enabled: true,
          throttleMinutes: 60,
          dailyCap: 8,
        },
      ],
      longTermProfile: "",
      goals: "",
      recentCards: [
        { sceneName: "评测洞察", title: "GUI eval regressions", at: "2026-06-01T03:00:00Z", tags: ["eval"] },
        { sceneName: "论文灵感", title: "Agent benchmark", at: "2026-06-01T03:10:00Z", tags: ["benchmark"] },
        { sceneName: "深度文章", title: "LLM judge rubric", at: "2026-06-01T03:20:00Z", tags: ["judge"] },
      ],
      recentSummariesTail: "用户在改本地推荐项目，也看到过评测文档。",
      triggerSummary: "屏幕显示 localhost:5173 和评测表格。",
      runAgent,
      maxFire: 2,
    });

    expect(selection.fire).toEqual(["scene-current-task", "scene-news"]);
  });
});
