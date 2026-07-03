import { describe, it, expect, vi, beforeEach } from "vitest";
import { loadChat, askChat, _getState, _resetForTest } from "./chatState";
import type { ChatTurn } from "../shared/types";

const turn = (p: Partial<ChatTurn>): ChatTurn => ({
  cardId: "c1", at: "2026-07-02T10:00:00Z", role: "assistant", text: "a", ...p,
});

function mockAside(over: Partial<Record<string, unknown>> = {}) {
  (window as unknown as { aside: unknown }).aside = {
    chatHistory: vi.fn(async () => [turn({ role: "user", text: "old q" }), turn({ text: "old a" })]),
    chatAsk: vi.fn(async () => ({ kind: "ok", turn: turn({ text: "new answer" }) })),
    chatCancel: vi.fn(async () => {}),
    ...over,
  };
}

describe("chatState", () => {
  beforeEach(() => { _resetForTest(); mockAside(); });

  it("loadChat populates turns once", async () => {
    loadChat("c1");
    // loaded flips synchronously (dedupe guard); turns arrive async — wait on them
    await vi.waitFor(() => expect(_getState("c1").turns).toHaveLength(2));
    expect(_getState("c1").turns.map(t => t.text)).toEqual(["old q", "old a"]);
    loadChat("c1"); // second call is a no-op
    expect((window as any).aside.chatHistory).toHaveBeenCalledTimes(1);
  });

  it("askChat sets pending, then appends user+assistant turns on ok", async () => {
    askChat("c1", "my q");
    expect(_getState("c1").pending?.question).toBe("my q");
    await vi.waitFor(() => expect(_getState("c1").pending).toBeNull());
    expect(_getState("c1").turns.map(t => [t.role, t.text]))
      .toEqual([["user", "my q"], ["assistant", "new answer"]]);
    expect(_getState("c1").error).toBeNull();
  });

  it("askChat surfaces errors and clears pending", async () => {
    mockAside({ chatAsk: vi.fn(async () => ({ kind: "timeout", message: "x" })) });
    askChat("c1", "q");
    await vi.waitFor(() => expect(_getState("c1").pending).toBeNull());
    expect(_getState("c1").error).toContain("超时");
    expect(_getState("c1").turns).toHaveLength(0);
  });

  it("canceled clears pending without an error", async () => {
    mockAside({ chatAsk: vi.fn(async () => ({ kind: "canceled" })) });
    askChat("c1", "q");
    await vi.waitFor(() => expect(_getState("c1").pending).toBeNull());
    expect(_getState("c1").error).toBeNull();
  });

  it("ignores a second ask while one is pending", async () => {
    let release!: (v: unknown) => void;
    mockAside({ chatAsk: vi.fn(() => new Promise(res => { release = res; })) });
    askChat("c1", "q1");
    askChat("c1", "q2");
    expect((window as any).aside.chatAsk).toHaveBeenCalledTimes(1);
    release({ kind: "canceled" });
  });
});
