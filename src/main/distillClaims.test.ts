import { describe, it, expect } from "vitest";
import { parseDistillResponse, distillClaims, shouldDistill, mergeClaims, DISTILL_INTERVAL_MS, buildChatDistillPrompt, distillChatClaims, shouldDistillChat, DISTILL_CHAT_MIN_NEW_TURNS } from "./distillClaims";
import type { RunAgentOpts, RunAgentResult } from "./recommender";
import type { PreferenceClaim } from "./preferenceClaims";
import type { Card, ChatTurn, Feedback } from "@shared/types";

const claim = (id: string, source: "user" | "inferred"): PreferenceClaim =>
  ({ id, statement: `s-${id}`, polarity: "like", importance: 5, support: [], validFromMs: 1, source });

const TEL = { durationSec: 0, costUsd: null, webSearch: null, webFetch: null, numTurns: null };
const DUMMY = { should_recommend: false, reasoning: "", card: null };
const agentReturning = (rawStdout: string) => async (_o: RunAgentOpts): Promise<RunAgentResult> =>
  ({ kind: "ok", response: DUMMY, rawStdout, telemetry: TEL });

function fb(action: Feedback["action"], title: string, over: Partial<Feedback> = {}): Feedback {
  return {
    cardId: title, sceneId: "s", at: "2026-06-01T00:00:00Z", action,
    cardSnapshot: { title, tags: ["rust"], sourceType: "paper", url: "u" }, ...over,
  };
}

describe("parseDistillResponse", () => {
  it("parses an array of claim drafts", () => {
    const out = parseDistillResponse('[{"statement":"likes hands-on","polarity":"like","importance":8,"topics":["rust"]}]');
    expect(out).toEqual([{ statement: "likes hands-on", polarity: "like", importance: 8, topics: ["rust"] }]);
  });

  it("drops entries with missing or invalid fields", () => {
    const out = parseDistillResponse('[{"statement":"ok","polarity":"like","importance":5},{"polarity":"like","importance":5},{"statement":"x","polarity":"meh","importance":5}]');
    expect(out.map(c => c.statement)).toEqual(["ok"]);
    expect(out[0].topics).toEqual([]);
  });

  it("unwraps a CLI envelope and fences", () => {
    const out = parseDistillResponse('{"result":"```json\\n[{\\"statement\\":\\"s\\",\\"polarity\\":\\"dislike\\",\\"importance\\":3}]\\n```"}');
    expect(out).toEqual([{ statement: "s", polarity: "dislike", importance: 3, topics: [] }]);
  });

  it("returns [] for non-array or garbage", () => {
    expect(parseDistillResponse('{"statement":"x"}')).toEqual([]);
    expect(parseDistillResponse("nope")).toEqual([]);
  });
});

describe("distillClaims", () => {
  it("turns drafts into PreferenceClaims stamped inferred + validFrom=now", async () => {
    const claims = await distillClaims({
      feedback: [fb("opened", "ProAgent paper")],
      runAgent: agentReturning('[{"statement":"likes proactive agents","polarity":"like","importance":7,"topics":["agent"]}]'),
      nowMs: 1000, idPrefix: "c",
    });
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({
      id: "c-0", statement: "likes proactive agents", polarity: "like", importance: 7,
      topics: ["agent"], source: "inferred", validFromMs: 1000,
    });
  });

  it("does not call the agent when there is no open/dislike history", async () => {
    let called = 0;
    const claims = await distillClaims({
      feedback: [fb("skipped", "x")],
      runAgent: async () => { called++; return { kind: "ok", response: DUMMY, rawStdout: "[]", telemetry: TEL }; },
      nowMs: 1, idPrefix: "c",
    });
    expect(called).toBe(0);
    expect(claims).toEqual([]);
  });

  it("returns [] (no throw) when the agent fails", async () => {
    const claims = await distillClaims({
      feedback: [fb("opened", "x")],
      runAgent: async () => ({ kind: "auth-error", httpStatus: 401, message: "no", telemetry: TEL }),
      nowMs: 1, idPrefix: "c",
    });
    expect(claims).toEqual([]);
  });
});

describe("shouldDistill", () => {
  it("waits until enough new feedback has accumulated", () => {
    expect(shouldDistill({ lastDistillMs: null, nowMs: 0, newFeedbackSince: 2 })).toBe(false);
  });

  it("runs the first time once enough feedback exists", () => {
    expect(shouldDistill({ lastDistillMs: null, nowMs: 0, newFeedbackSince: 10 })).toBe(true);
  });

  it("waits within the interval even with enough feedback", () => {
    expect(shouldDistill({ lastDistillMs: 0, nowMs: 1000, newFeedbackSince: 10 })).toBe(false);
  });

  it("runs after the interval with enough feedback", () => {
    expect(shouldDistill({ lastDistillMs: 0, nowMs: DISTILL_INTERVAL_MS + 1, newFeedbackSince: 10 })).toBe(true);
  });
});

describe("mergeClaims", () => {
  it("keeps user claims and replaces inferred ones", () => {
    const out = mergeClaims([claim("u", "user"), claim("oldinf", "inferred")], [claim("newinf", "inferred")]);
    expect(out.map(c => c.id).sort()).toEqual(["newinf", "u"]);
  });
});

function chatCard(id: string, title: string, tags: string[] = ["agent"]): Card {
  return {
    id, sceneId: "s1", sceneName: "Agent 工具", createdAt: "2026-06-01T00:00:00Z",
    title, summary: title, url: `https://example.com/${id}`, whyRelevant: "w",
    tags, sourceType: "blog", triggerSummaryFile: "f.md",
  };
}
function userTurn(cardId: string, text: string, at = "2026-06-01T08:00:00Z"): ChatTurn {
  return { cardId, at, role: "user", text };
}

describe("buildChatDistillPrompt", () => {
  it("includes card titles, questions, scenes, and topics", () => {
    const p = buildChatDistillPrompt({
      questions: [{ cardTitle: "Agent 框架落地", question: "怎么实现？", sceneName: "Agent 工具" }],
      topics: ["agent", "rust"],
    });
    expect(p).toContain("Agent 框架落地");
    expect(p).toContain("怎么实现");
    expect(p).toContain("Agent 工具");
    expect(p).toContain("agent");
    expect(p).toContain("追问");
  });
});

describe("distillChatClaims", () => {
  it("turns user questions into inferred PreferenceClaims", async () => {
    const cards = [chatCard("1", "Agent 框架落地实践")];
    const turns = [userTurn("1", "这个怎么落地实现？")];
    const claims = await distillChatClaims({
      chatTurns: turns,
      cards,
      runAgent: agentReturning('[{"statement":"偏好追问工程落地细节","polarity":"like","importance":8,"topics":["agent"]}]'),
      nowMs: 2000, idPrefix: "cc",
    });
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({
      id: "cc-0", statement: "偏好追问工程落地细节", polarity: "like", importance: 8,
      topics: ["agent"], source: "inferred", validFromMs: 2000,
    });
  });

  it("does not call the agent when there are no user turns", async () => {
    let called = 0;
    const claims = await distillChatClaims({
      chatTurns: [{ cardId: "1", at: "2026-06-01T08:00:00Z", role: "assistant", text: "答", engine: "codex", sessionId: "s" }],
      cards: [chatCard("1", "卡")],
      runAgent: async () => { called++; return { kind: "ok", response: DUMMY, rawStdout: "[]", telemetry: TEL }; },
      nowMs: 1, idPrefix: "cc",
    });
    expect(called).toBe(0);
    expect(claims).toEqual([]);
  });

  it("returns [] (no throw) when the agent fails", async () => {
    const claims = await distillChatClaims({
      chatTurns: [userTurn("1", "为什么？")],
      cards: [chatCard("1", "卡")],
      runAgent: async () => ({ kind: "auth-error", httpStatus: 401, message: "no", telemetry: TEL }),
      nowMs: 1, idPrefix: "cc",
    });
    expect(claims).toEqual([]);
  });
});

describe("shouldDistillChat", () => {
  it("waits until enough new user turns have accumulated", () => {
    expect(shouldDistillChat({ lastDistillMs: null, nowMs: 0, newTurnsSince: 1 })).toBe(false);
  });

  it("runs the first time once enough turns exist", () => {
    expect(shouldDistillChat({ lastDistillMs: null, nowMs: 0, newTurnsSince: DISTILL_CHAT_MIN_NEW_TURNS + 1 })).toBe(true);
  });

  it("waits within the interval even with enough turns", () => {
    expect(shouldDistillChat({ lastDistillMs: 0, nowMs: 1000, newTurnsSince: 10 })).toBe(false);
  });

  it("runs after the interval with enough turns", () => {
    expect(shouldDistillChat({ lastDistillMs: 0, nowMs: DISTILL_INTERVAL_MS + 1, newTurnsSince: 5 })).toBe(true);
  });
});
