import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseAgentOutput, validateAgentResponse } from "./recommender";
import { parseMetaResponse } from "./metaSelector";
import { parseThreadId } from "./chatEngine";

const MOCK_BIN = path.resolve(__dirname, "../../scripts/mock-agent.mjs");

function runMock(args: string[], stdin: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [MOCK_BIN, ...args]);
    let stdout = ""; let stderr = "";
    child.stdout.on("data", b => { stdout += b.toString(); });
    child.stderr.on("data", b => { stderr += b.toString(); });
    child.stdin.write(stdin);
    child.stdin.end();
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}

function tmpOut(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), "aside-mock-")), "out.txt");
}

describe("mock-agent", () => {
  it("answers a recommendation prompt with a valid AgentResponse", async () => {
    const out = tmpOut();
    const prompt = '输出严格 JSON schema: {"should_recommend": boolean, ...}\n触发摘要：用户在准备开源一个本地推荐器。';
    const r = await runMock(["--search", "exec", "--output-last-message", out, "-"], prompt);
    expect(r.code).toBe(0);
    const parsed = parseAgentOutput(fs.readFileSync(out, "utf8"));
    const v = validateAgentResponse(parsed);
    expect(v.ok).toBe(true);
  });

  it("answers a meta prompt by firing the first candidate scene", async () => {
    const out = tmpOut();
    const prompt = [
      "你是 Aside 的 meta-决策器。",
      "- id=scene-current-task | name=当前任务助攻 | prompt=帮助当前任务",
      "- id=scene-ai-frontier | name=AI frontier | prompt=前沿动态",
      '输出 JSON：{"reasoning": string, "fire": string[]}',
    ].join("\n");
    const r = await runMock(["exec", "--output-last-message", out, "-"], prompt);
    expect(r.code).toBe(0);
    const meta = parseMetaResponse(fs.readFileSync(out, "utf8"));
    expect(meta.fire).toEqual(["scene-current-task"]);
  });

  it("answers a chat prompt with text and emits a thread.started event", async () => {
    const out = tmpOut();
    const r = await runMock(["exec", "--json", "--output-last-message", out, "-"], "这张卡讲了什么？");
    expect(r.code).toBe(0);
    expect(fs.readFileSync(out, "utf8").trim().length).toBeGreaterThan(0);
    expect(parseThreadId(r.stdout)).toMatch(/^mock-/);
  });

  it("responds to --version for doctor probes", async () => {
    const r = await runMock(["--version"], "");
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/mock-agent/);
  });
});
