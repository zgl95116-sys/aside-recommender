import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildAnthropicRequest,
  buildOpenAIRequest,
  extractAnthropicText,
  extractOpenAIText,
  parseAgentArgv,
} from "../../scripts/api-agent.mjs";
import { buildChatFirstArgs, buildChatResumeArgs } from "./chatEngine";

const BRIDGE = path.resolve(__dirname, "../../scripts/api-agent.mjs");

describe("parseAgentArgv", () => {
  it("parses the recommender-style exec argv", () => {
    const args = [
      "--search", "--ask-for-approval", "never", "exec", "--ignore-user-config",
      "--ignore-rules", "--sandbox", "read-only", "--skip-git-repo-check",
      "--ephemeral", "--color", "never", "-c", 'model_reasoning_effort="low"',
      "--cd", "/tmp", "--output-last-message", "/tmp/out.txt", "-",
    ];
    const p = parseAgentArgv(args);
    expect(p.mode).toBe("exec");
    expect(p.sessionId).toBeNull();
    expect(p.outputFile).toBe("/tmp/out.txt");
    expect(p.images).toEqual([]);
  });

  it("parses the real chat first/resume argv from chatEngine", () => {
    const first = parseAgentArgv(buildChatFirstArgs({
      outputFile: "/tmp/o.txt", cwd: "/tmp", reasoningEffort: "low", search: true,
    }));
    expect(first.mode).toBe("exec");
    expect(first.emitThread).toBe(true); // --json present on chat calls

    const resume = parseAgentArgv(buildChatResumeArgs({
      outputFile: "/tmp/o.txt", sessionId: "sess-42", reasoningEffort: "low", search: false,
    }));
    expect(resume.mode).toBe("resume");
    expect(resume.sessionId).toBe("sess-42");
    expect(resume.outputFile).toBe("/tmp/o.txt");
  });

  it("collects repeated -i image attachments", () => {
    const p = parseAgentArgv(["exec", "-i", "/tmp/a.jpg", "-i", "/tmp/b.jpg", "--output-last-message", "/tmp/o", "-"]);
    expect(p.images).toEqual(["/tmp/a.jpg", "/tmp/b.jpg"]);
  });
});

describe("request builders", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-api-"));
  const img = path.join(dir, "shot.jpg");
  fs.writeFileSync(img, Buffer.from([0xff, 0xd8, 0xff, 0xe0]));

  it("builds an anthropic /v1/messages request with image blocks and history", () => {
    const r = buildAnthropicRequest({
      baseUrl: "https://api.anthropic.com", apiKey: "sk-test", model: "claude-opus-4-8",
      maxTokens: 4096, prompt: "hello", images: [img],
      history: [{ role: "user", content: "hi" }, { role: "assistant", content: "yo" }],
    });
    expect(r.url).toBe("https://api.anthropic.com/v1/messages");
    expect(r.headers["x-api-key"]).toBe("sk-test");
    expect(r.headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(r.body);
    expect(body.model).toBe("claude-opus-4-8");
    expect(body.messages).toHaveLength(3);
    const last = body.messages[2];
    expect(last.role).toBe("user");
    expect(last.content[0].type).toBe("image");
    expect(last.content[0].source.media_type).toBe("image/jpeg");
    expect(last.content[0].source.data.length).toBeGreaterThan(0);
    expect(last.content[1]).toEqual({ type: "text", text: "hello" });
  });

  it("builds an openai chat/completions request with data-URI images", () => {
    const r = buildOpenAIRequest({
      baseUrl: "https://relay.example/v1", apiKey: "k", model: "gpt-x",
      maxTokens: 4096, prompt: "hello", images: [img], history: [],
    });
    expect(r.url).toBe("https://relay.example/v1/chat/completions");
    expect(r.headers.authorization).toBe("Bearer k");
    const body = JSON.parse(r.body);
    const content = body.messages[0].content;
    expect(content[0].image_url.url.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(content[1]).toEqual({ type: "text", text: "hello" });
  });

  it("extracts text from both response shapes", () => {
    expect(extractAnthropicText({
      content: [{ type: "thinking", thinking: "" }, { type: "text", text: "A" }, { type: "text", text: "B" }],
      stop_reason: "end_turn",
    })).toBe("A\nB");
    expect(extractOpenAIText({ choices: [{ message: { content: "C" } }] })).toBe("C");
  });

  it("throws on anthropic refusals", () => {
    expect(() => extractAnthropicText({ content: [], stop_reason: "refusal" })).toThrow(/refus/i);
  });
});

describe("api-agent E2E against a fake API", () => {
  let server: http.Server;
  let baseUrl: string;
  const requests: { url: string; body: string }[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = "";
      req.on("data", c => { body += c; });
      req.on("end", () => {
        requests.push({ url: req.url ?? "", body });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({
          content: [{ type: "text", text: `answer ${requests.length}` }],
          stop_reason: "end_turn",
        }));
      });
    });
    await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });
  afterAll(() => { server.close(); });

  function runBridge(args: string[], stdin: string, dataDir: string) {
    return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, [BRIDGE, ...args], {
        env: {
          ...process.env,
          ASIDE_API_BASE: baseUrl, ASIDE_API_KEY: "k", ASIDE_API_MODEL: "m",
          ASIDE_API_FLAVOR: "anthropic", ASIDE_DATA_DIR: dataDir,
        },
      });
      let stdout = ""; let stderr = "";
      child.stdout.on("data", b => { stdout += b.toString(); });
      child.stderr.on("data", b => { stderr += b.toString(); });
      child.stdin.write(stdin);
      child.stdin.end();
      child.on("close", code => resolve({ code, stdout, stderr }));
    });
  }

  it("first chat call answers, emits thread.started, and resume replays history", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-api-e2e-"));
    const out1 = path.join(dir, "o1.txt");

    const first = await runBridge(
      buildChatFirstArgs({ outputFile: out1, cwd: dir, reasoningEffort: "low", search: false }),
      "first question", dir);
    expect(first.code).toBe(0);
    expect(fs.readFileSync(out1, "utf8")).toContain("answer 1");
    const started = JSON.parse(first.stdout.trim().split("\n")[0]);
    expect(started.type).toBe("thread.started");

    const out2 = path.join(dir, "o2.txt");
    const resume = await runBridge(
      buildChatResumeArgs({ outputFile: out2, sessionId: started.thread_id, reasoningEffort: "low", search: false }),
      "second question", dir);
    expect(resume.code).toBe(0);
    expect(fs.readFileSync(out2, "utf8")).toContain("answer 2");

    const secondBody = JSON.parse(requests[1].body);
    const texts = JSON.stringify(secondBody.messages);
    expect(texts).toContain("first question");
    expect(texts).toContain("answer 1");
    expect(texts).toContain("second question");
  }, 15_000);
});
