import { describe, it, expect } from "vitest";
import { buildChatFirstArgs, buildChatResumeArgs, parseThreadId, lastAgentMessage } from "./chatEngine";

describe("buildChatFirstArgs", () => {
  const base = { outputFile: "/tmp/o.txt", cwd: "/w", reasoningEffort: "low", search: true };

  it("persists the session (no --ephemeral) and emits JSONL events", () => {
    const args = buildChatFirstArgs(base);
    expect(args).not.toContain("--ephemeral");
    expect(args).toContain("--json");
    expect(args).toContain("--search");
    expect(args.join(" ")).toContain("--sandbox read-only");
    expect(args.join(" ")).toContain("--output-last-message /tmp/o.txt");
    expect(args[args.length - 1]).toBe("-"); // prompt via stdin
  });

  it("omits --search when disabled and adds -m when model set", () => {
    const args = buildChatFirstArgs({ ...base, search: false, model: "gpt-5" });
    expect(args).not.toContain("--search");
    expect(args.join(" ")).toContain("-m gpt-5");
  });
});

describe("buildChatResumeArgs", () => {
  const base = { outputFile: "/tmp/o.txt", sessionId: "sess-1", reasoningEffort: "low", search: true };

  it("targets exec resume with the session id and stdin prompt", () => {
    const args = buildChatResumeArgs(base);
    const s = args.join(" ");
    expect(s).toContain("exec resume");
    // codex-cli 0.142.3: resume rejects --sandbox/--color/--cd (inherited from
    // the original session) — passing them is an instant exit 1.
    expect(args).not.toContain("--sandbox");
    expect(args).not.toContain("--color");
    expect(args).not.toContain("--cd");
    expect(args).not.toContain("--ephemeral");
    expect(args).toContain("--json");
    // positional order: ... <SESSION_ID> -
    expect(args[args.length - 2]).toBe("sess-1");
    expect(args[args.length - 1]).toBe("-");
  });
});

describe("parseThreadId", () => {
  it("finds thread.started among JSONL events", () => {
    const out = [
      '{"type":"thread.started","thread_id":"019f2213-3e2c"}',
      '{"type":"turn.started"}',
    ].join("\n");
    expect(parseThreadId(out)).toBe("019f2213-3e2c");
  });
  it("survives noise and partial lines", () => {
    expect(parseThreadId("warning: something\n{broken json\n")).toBeNull();
    expect(parseThreadId("")).toBeNull();
  });
});

describe("lastAgentMessage", () => {
  it("returns the last agent_message text", () => {
    const out = [
      '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"first"}}',
      '{"type":"item.completed","item":{"id":"item_1","type":"agent_message","text":"second"}}',
      '{"type":"turn.completed","usage":{}}',
    ].join("\n");
    expect(lastAgentMessage(out)).toBe("second");
  });
  it("returns null when absent", () => {
    expect(lastAgentMessage('{"type":"turn.started"}')).toBeNull();
  });
});
