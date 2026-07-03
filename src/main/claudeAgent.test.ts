import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { adaptPrompt, buildClaudeArgs, extractClaudeResult } from "../../scripts/claude-agent.mjs";
import { buildChatFirstArgs, buildChatResumeArgs } from "./chatEngine";

const BRIDGE = path.resolve(__dirname, "../../scripts/claude-agent.mjs");

describe("buildClaudeArgs", () => {
  it("builds a first-call print invocation", () => {
    const args = buildClaudeArgs({ mode: "exec", sessionId: null, model: "", tools: "Read,WebSearch" });
    expect(args).toContain("-p");
    const of = args.indexOf("--output-format");
    expect(args[of + 1]).toBe("json");
    expect(args).not.toContain("--resume");
    const t = args.indexOf("--tools");
    expect(args.slice(t + 1, t + 3)).toEqual(["Read", "WebSearch"]);
  });

  it("adds --resume and --model when set", () => {
    const args = buildClaudeArgs({ mode: "resume", sessionId: "sess-1", model: "claude-opus-4-8", tools: "" });
    const r = args.indexOf("--resume");
    expect(args[r + 1]).toBe("sess-1");
    const m = args.indexOf("--model");
    expect(args[m + 1]).toBe("claude-opus-4-8");
    expect(args).not.toContain("--tools");
  });
});

describe("adaptPrompt", () => {
  it("prepends screenshot paths for image attachments", () => {
    const p = adaptPrompt("summarize", ["/tmp/a.jpg", "/tmp/b.jpg"]);
    expect(p).toContain("/tmp/a.jpg");
    expect(p).toContain("/tmp/b.jpg");
    expect(p.endsWith("summarize")).toBe(true);
  });
  it("passes prompts through unchanged without images", () => {
    expect(adaptPrompt("hello", [])).toBe("hello");
  });
});

describe("extractClaudeResult", () => {
  it("returns text and session id on success", () => {
    expect(extractClaudeResult({ type: "result", is_error: false, result: "ok", session_id: "s1" }))
      .toEqual({ text: "ok", sessionId: "s1" });
  });
  it("throws on error results", () => {
    expect(() => extractClaudeResult({ type: "result", is_error: true, subtype: "error_during_execution", result: "boom" }))
      .toThrow(/boom|error_during_execution/);
  });
});

describe("claude-agent E2E against a fake claude bin", () => {
  function makeFakeClaude(dir: string): string {
    const argvLog = path.join(dir, "argv.jsonl");
    const bin = path.join(dir, "fake-claude.mjs");
    fs.writeFileSync(bin, `#!/usr/bin/env node
import fs from "node:fs";
const stdin = fs.readFileSync(0, "utf8");
fs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify({ argv: process.argv.slice(2), stdin }) + "\\n");
process.stdout.write(JSON.stringify({ type: "result", is_error: false, result: "fake answer", session_id: "fake-sess-1" }));
`);
    fs.chmodSync(bin, 0o755);
    return bin;
  }

  it("first call writes output + emits thread.started; resume passes --resume", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-claude-"));
    const fake = makeFakeClaude(dir);
    const out1 = path.join(dir, "o1.txt");

    const run = (args: string[], stdin: string) =>
      new Promise<{ code: number | null; stdout: string }>((resolve) => {
        const child = spawn(process.execPath, [BRIDGE, ...args], {
          env: { ...process.env, ASIDE_CLAUDE_BIN: fake },
        });
        let stdout = "";
        child.stdout.on("data", b => { stdout += b.toString(); });
        child.stdin.write(stdin);
        child.stdin.end();
        child.on("close", code => resolve({ code, stdout }));
      });

    const first = await run(
      buildChatFirstArgs({ outputFile: out1, cwd: dir, reasoningEffort: "low", search: false }),
      "question one");
    expect(first.code).toBe(0);
    expect(fs.readFileSync(out1, "utf8")).toBe("fake answer");
    const started = JSON.parse(first.stdout.trim().split("\n")[0]);
    expect(started).toEqual({ type: "thread.started", thread_id: "fake-sess-1" });

    const out2 = path.join(dir, "o2.txt");
    const resume = await run(
      buildChatResumeArgs({ outputFile: out2, sessionId: "fake-sess-1", reasoningEffort: "low", search: false }),
      "question two");
    expect(resume.code).toBe(0);

    const calls = fs.readFileSync(path.join(dir, "argv.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l));
    expect(calls[0].stdin).toContain("question one");
    expect(calls[0].argv).not.toContain("--resume");
    const r = calls[1].argv.indexOf("--resume");
    expect(calls[1].argv[r + 1]).toBe("fake-sess-1");
  }, 15_000);
});
