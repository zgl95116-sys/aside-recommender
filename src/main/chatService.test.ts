import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ChatService } from "./chatService";
import { ChatStore } from "./chatStore";
import type { ChatRunOpts, ChatRunResult } from "./chatEngine";
import type { ChatContext } from "./chatContext";
import type { Card } from "@shared/types";

const card = (over: Partial<Card> = {}): Card => ({
  id: "c1", sceneId: "s", sceneName: "S", createdAt: "2026-07-02T09:41:00Z",
  title: "T", summary: "sum", url: "https://x.com", whyRelevant: "why",
  tags: [], sourceType: "paper", triggerSummaryFile: "t.md",
  agentReasoning: "reasoning", ...over,
});

const ctx = (c: Card): ChatContext => ({
  card: c, triggerSummary: { file: "t.md", content: "trigger" },
  recentSummaries: [], memoryText: "mem", longTermProfile: "", goals: "",
  latestSummaryFile: "s1.md",
});

const okRun = (answer = "the answer", threadId: string | null = "th-1"): ChatRunResult => ({
  kind: "ok", answer, threadId,
  telemetry: { durationSec: 1, costUsd: null, webSearch: null, webFetch: null, numTurns: null },
});
const errRun = (kind: "exit-error"): ChatRunResult => ({
  kind, code: 1, rawStderr: "session not found",
  telemetry: { durationSec: 0, costUsd: null, webSearch: null, webFetch: null, numTurns: null },
});

function setup(runChat: (o: ChatRunOpts) => Promise<ChatRunResult>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-chatsvc-"));
  const chats = new ChatStore(path.join(root, "chats.jsonl"));
  const c = card();
  const svc = new ChatService({
    findCard: (id) => (id === c.id ? c : undefined),
    chats,
    buildContext: (cc) => ctx(cc),
    readLatestSummary: () => ({ file: "s2.md", content: "fresh screen text" }),
    runChat,
    now: () => new Date("2026-07-02T10:00:00Z"),
  });
  return { svc, chats, c };
}

describe("ChatService.ask", () => {
  it("first turn: sends the full-context prompt and persists both turns with the thread id", async () => {
    const runChat = vi.fn(async (o: ChatRunOpts) => {
      expect(o.call.mode).toBe("first");
      expect(o.call.prompt).toContain("reasoning");
      expect(o.call.prompt).toContain("my question");
      return okRun();
    });
    const { svc, chats } = setup(runChat);
    const r = await svc.ask("c1", "my question");
    expect(r.kind).toBe("ok");
    const h = chats.historyFor("c1");
    expect(h.map(t => [t.role, t.text])).toEqual([["user", "my question"], ["assistant", "the answer"]]);
    expect(h[1].sessionId).toBe("th-1");
    expect(h[1].latestSummaryFile).toBe("s1.md");
  });

  it("later turns: resumes the stored session with just the question", async () => {
    const calls: ChatRunOpts[] = [];
    const runChat = vi.fn(async (o: ChatRunOpts) => { calls.push(o); return okRun("a", "th-1"); });
    const { svc } = setup(runChat);
    await svc.ask("c1", "q1");
    await svc.ask("c1", "q2");
    expect(calls[1].call.mode).toBe("resume");
    expect(calls[1].call).toMatchObject({ sessionId: "th-1" });
    expect(calls[1].call.prompt).toContain("q2");
    expect(calls[1].call.prompt).not.toContain("reasoning"); // no full context replay
  });

  it("resume: prepends the freshness block when a newer summary appeared", async () => {
    const calls: ChatRunOpts[] = [];
    const runChat = vi.fn(async (o: ChatRunOpts) => { calls.push(o); return okRun("a", "th-1"); });
    const { svc } = setup(runChat);
    await svc.ask("c1", "q1"); // records latestSummaryFile s1.md
    await svc.ask("c1", "q2"); // readLatestSummary → s2.md ≠ s1.md
    expect(calls[1].call.prompt).toContain("[上下文更新]");
    expect(calls[1].call.prompt).toContain("fresh screen text");
  });

  it("resume failure: rebuilds once with transcript, stores the new session id", async () => {
    let n = 0;
    const calls: ChatRunOpts[] = [];
    const runChat = vi.fn(async (o: ChatRunOpts) => {
      calls.push(o); n++;
      if (n === 1) return okRun("a1", "th-1");        // first turn
      if (n === 2) return errRun("exit-error");        // resume fails
      return okRun("a2", "th-2");                      // rebuild succeeds
    });
    const { svc, chats } = setup(runChat);
    await svc.ask("c1", "q1");
    const r = await svc.ask("c1", "q2");
    expect(r.kind).toBe("ok");
    expect(calls[2].call.mode).toBe("first");
    expect(calls[2].call.prompt).toContain("此前的对话");
    expect(calls[2].call.prompt).toContain("q1");
    expect(chats.currentSessionId("c1")).toBe("th-2");
  });

  it("persists nothing on timeout and reports it", async () => {
    const runChat = vi.fn(async (): Promise<ChatRunResult> => ({
      kind: "timeout", telemetry: { durationSec: 120, costUsd: null, webSearch: null, webFetch: null, numTurns: null },
    }));
    const { svc, chats } = setup(runChat);
    const r = await svc.ask("c1", "q");
    expect(r.kind).toBe("timeout");
    expect(chats.historyFor("c1")).toHaveLength(0);
  });

  it("rejects a second concurrent ask for the same card with busy", async () => {
    let release!: (v: ChatRunResult) => void;
    const gate = new Promise<ChatRunResult>(res => { release = res; });
    const runChat = vi.fn(() => gate);
    const { svc } = setup(runChat);
    const p1 = svc.ask("c1", "q1");
    const r2 = await svc.ask("c1", "q2");
    expect(r2.kind).toBe("busy");
    release(okRun());
    expect((await p1).kind).toBe("ok");
  });

  it("cancel aborts the in-flight call and persists nothing", async () => {
    const runChat = vi.fn(async (o: ChatRunOpts): Promise<ChatRunResult> => {
      return await new Promise(res => {
        o.signal?.addEventListener("abort", () => res({
          kind: "canceled", telemetry: { durationSec: 0, costUsd: null, webSearch: null, webFetch: null, numTurns: null },
        }));
      });
    });
    const { svc, chats } = setup(runChat);
    const p = svc.ask("c1", "q");
    svc.cancel("c1");
    expect((await p).kind).toBe("canceled");
    expect(chats.historyFor("c1")).toHaveLength(0);
  });

  it("returns card-not-found for unknown cards", async () => {
    const { svc } = setup(vi.fn(async () => okRun()));
    expect((await svc.ask("nope", "q")).kind).toBe("card-not-found");
  });
});
