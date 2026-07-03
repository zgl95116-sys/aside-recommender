import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ChatStore } from "./chatStore";
import type { ChatTurn } from "@shared/types";

function tmpStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-chat-"));
  return new ChatStore(path.join(root, "chats.jsonl"));
}

const turn = (p: Partial<ChatTurn>): ChatTurn => ({
  cardId: "c1", at: "2026-07-02T10:00:00Z", role: "user", text: "q", ...p,
});

describe("ChatStore", () => {
  it("appends and filters history by cardId in order", () => {
    const s = tmpStore();
    s.append(turn({ text: "q1" }));
    s.append(turn({ cardId: "other", text: "x" }));
    s.append(turn({ role: "assistant", text: "a1" }));
    expect(s.historyFor("c1").map(t => t.text)).toEqual(["q1", "a1"]);
    expect(s.all()).toHaveLength(3);
  });

  it("currentSessionId is the last assistant turn's sessionId", () => {
    const s = tmpStore();
    expect(s.currentSessionId("c1")).toBeNull();
    s.append(turn({}));
    s.append(turn({ role: "assistant", text: "a1", sessionId: "sess-1" }));
    s.append(turn({ text: "q2" }));
    s.append(turn({ role: "assistant", text: "a2", sessionId: "sess-2" }));
    expect(s.currentSessionId("c1")).toBe("sess-2");
  });

  it("currentSessionId skips assistant turns without sessionId", () => {
    const s = tmpStore();
    s.append(turn({ role: "assistant", text: "a1", sessionId: "sess-1" }));
    s.append(turn({ role: "assistant", text: "a2" })); // e.g. threadId parse failed
    expect(s.currentSessionId("c1")).toBe("sess-1");
  });

  it("skips corrupt lines instead of failing the whole read", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-chat-"));
    const file = path.join(root, "chats.jsonl");
    const s = new ChatStore(file);
    s.append(turn({ text: "q1" }));
    fs.appendFileSync(file, "{corrupt\n");
    s.append(turn({ role: "assistant", text: "a1" }));
    expect(s.all().map(t => t.text)).toEqual(["q1", "a1"]);
  });

  it("lastSeenSummaryFile tracks the newest recorded summary basename", () => {
    const s = tmpStore();
    expect(s.lastSeenSummaryFile("c1")).toBeNull();
    s.append(turn({ role: "assistant", text: "a1", latestSummaryFile: "f1.md" }));
    s.append(turn({ role: "assistant", text: "a2", latestSummaryFile: "f2.md" }));
    expect(s.lastSeenSummaryFile("c1")).toBe("f2.md");
  });
});
