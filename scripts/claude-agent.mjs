#!/usr/bin/env node
// Claude Code CLI adapter. Translates the codex argv protocol OpenAside's
// engines speak (stdin prompt, -i images, --output-last-message,
// `exec resume <id>`, thread.started JSONL) into headless `claude -p` calls:
//
//   claude -p --output-format json [--resume <id>] [--model m] [--tools ...]
//
// Chat resume maps onto claude's own sessions: the session_id from the JSON
// result is emitted as thread.started and passed back via --resume.
// Image attachments become file paths in the prompt; the Read tool lets
// claude open them.
//
//   ASIDE_AGENT_BIN=./scripts/claude-agent.mjs
//
// Env:
//   ASIDE_CLAUDE_BIN     claude binary            (default: claude)
//   ASIDE_CLAUDE_MODEL   --model override         (default: account default)
//   ASIDE_CLAUDE_TOOLS   comma-separated tool list (default "Read,WebSearch";
//                        empty string disables the flag entirely)

import fs from "node:fs";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parseAgentArgv } from "./api-agent.mjs";

// ── Pure helpers (unit-tested) ──────────────────────────────────────────────

export function buildClaudeArgs({ mode, sessionId, model, tools }) {
  const toolList = (tools ?? "").split(",").map(t => t.trim()).filter(Boolean);
  return [
    "-p",
    "--output-format", "json",
    ...(mode === "resume" && sessionId ? ["--resume", sessionId] : []),
    ...(model ? ["--model", model] : []),
    ...(toolList.length ? ["--tools", ...toolList] : []),
  ];
}

export function adaptPrompt(prompt, images) {
  if (!images.length) return prompt;
  const list = images.map(f => `- ${f}`).join("\n");
  return `First, Read these screenshot files for visual context:\n${list}\n\n${prompt}`;
}

export function extractClaudeResult(json) {
  if (json.is_error) {
    throw new Error(`claude error (${json.subtype ?? "unknown"}): ${String(json.result ?? "").slice(0, 400)}`);
  }
  const text = json.result;
  if (!text) throw new Error("empty result from claude");
  return { text, sessionId: json.session_id ?? null };
}

// ── Main ────────────────────────────────────────────────────────────────────

function runClaude(bin, args, stdin) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", b => { stdout += b.toString(); });
    child.stderr.on("data", b => { stderr += b.toString(); });
    child.stdin.on("error", () => {});
    child.stdin.write(stdin);
    child.stdin.end();
    child.on("error", reject);
    child.on("close", code => {
      if (code !== 0) reject(new Error(`claude exit ${code}: ${stderr.slice(0, 400)}`));
      else resolve(stdout);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--version")) {
    process.stdout.write("claude-agent 1.0.0 (OpenAside Claude Code CLI adapter)\n");
    return;
  }
  const parsed = parseAgentArgv(args);
  const prompt = adaptPrompt(fs.readFileSync(0, "utf8"), parsed.images);

  const stdout = await runClaude(
    process.env.ASIDE_CLAUDE_BIN || "claude",
    buildClaudeArgs({
      mode: parsed.mode,
      sessionId: parsed.sessionId,
      model: process.env.ASIDE_CLAUDE_MODEL || "",
      tools: process.env.ASIDE_CLAUDE_TOOLS ?? "Read,WebSearch",
    }),
    prompt,
  );

  const { text, sessionId } = extractClaudeResult(JSON.parse(stdout));

  if (parsed.emitThread && sessionId) {
    process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: sessionId }) + "\n");
  }
  if (parsed.outputFile) fs.writeFileSync(parsed.outputFile, text);
  else process.stdout.write(text + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(String(e?.message ?? e)); process.exit(1); });
}
