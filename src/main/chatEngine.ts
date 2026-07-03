// Card-chat codex adapter: argv builders for first/resumed turns, JSONL event
// parsing, and a text-mode spawn runner. Unlike recommendation runs (see
// recommender.ts) chat sessions are NOT --ephemeral — they must persist to
// ~/.codex/sessions/ so follow-up turns can `codex exec resume` them.
// Verified against codex-cli 0.142.3.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { CHAT_TIMEOUT_MS } from "./config";
import { terminateChild } from "./terminateChild";
import { DISABLED_CODEX_FEATURES, isAuthErrorText } from "./recommender";
import type { AgentTelemetry } from "./recommender";

export type ChatEngineCall =
  | { mode: "first"; prompt: string }
  | { mode: "resume"; sessionId: string; prompt: string };

export type ChatRunOpts = {
  call: ChatEngineCall;
  timeoutMs?: number;
  codexBin?: string;
  cwd?: string;
  /** Abort → SIGTERM the child and resolve kind:"canceled". */
  signal?: AbortSignal;
  logger?: (line: string) => void;
};

export type ChatRunResult =
  | { kind: "ok"; answer: string; threadId: string | null; telemetry: AgentTelemetry }
  | { kind: "timeout"; telemetry: AgentTelemetry }
  | { kind: "canceled"; telemetry: AgentTelemetry }
  | { kind: "auth-error"; message: string; telemetry: AgentTelemetry }
  | { kind: "exit-error"; code: number; rawStderr: string; telemetry: AgentTelemetry };

/** Injection seam: chatService takes a RunChat, tests pass a vi.fn(). */
export type RunChat = (opts: ChatRunOpts) => Promise<ChatRunResult>;

export function buildChatFirstArgs(o: {
  outputFile: string; cwd: string; model?: string; reasoningEffort: string; search: boolean;
}): string[] {
  return [
    ...(o.search ? ["--search"] : []),
    "--ask-for-approval", "never",
    ...DISABLED_CODEX_FEATURES.flatMap(f => ["--disable", f]),
    "exec",
    "--ignore-user-config",
    "--ignore-rules",
    "--sandbox", "read-only",
    "--skip-git-repo-check",
    "--color", "never",
    "--json",
    ...(o.model ? ["-m", o.model] : []),
    "-c", `model_reasoning_effort="${o.reasoningEffort}"`,
    "--cd", o.cwd,
    "--output-last-message", o.outputFile,
    "-",
  ];
}

export function buildChatResumeArgs(o: {
  outputFile: string; sessionId: string; model?: string; reasoningEffort: string; search: boolean;
}): string[] {
  // `exec resume` rejects --sandbox/--color/--cd: sandbox policy is inherited
  // from the original session (instant exit 1 on codex-cli 0.142.3 otherwise).
  return [
    ...(o.search ? ["--search"] : []),
    "--ask-for-approval", "never",
    ...DISABLED_CODEX_FEATURES.flatMap(f => ["--disable", f]),
    "exec", "resume",
    "--ignore-user-config",
    "--ignore-rules",
    "--skip-git-repo-check",
    "--json",
    ...(o.model ? ["-m", o.model] : []),
    "-c", `model_reasoning_effort="${o.reasoningEffort}"`,
    "--output-last-message", o.outputFile,
    o.sessionId,
    "-",
  ];
}

function eachJsonEvent(jsonlStdout: string, fn: (ev: any) => void): void {
  for (const line of jsonlStdout.split("\n")) {
    const s = line.trim();
    if (!s.startsWith("{")) continue;
    try { fn(JSON.parse(s)); } catch { /* partial or non-event line */ }
  }
}

export function parseThreadId(jsonlStdout: string): string | null {
  let id: string | null = null;
  eachJsonEvent(jsonlStdout, ev => {
    if (id === null && ev?.type === "thread.started" && typeof ev.thread_id === "string") id = ev.thread_id;
  });
  return id;
}

/** Fallback answer source when the --output-last-message file is empty. */
export function lastAgentMessage(jsonlStdout: string): string | null {
  let msg: string | null = null;
  eachJsonEvent(jsonlStdout, ev => {
    if (ev?.type === "item.completed" && ev.item?.type === "agent_message" && typeof ev.item.text === "string") {
      msg = ev.item.text;
    }
  });
  return msg;
}

export const runCodexChat: RunChat = async (opts) => {
  const bin = opts.codexBin ?? process.env.ASIDE_AGENT_BIN ?? "codex";
  const timeout = opts.timeoutMs ?? CHAT_TIMEOUT_MS;
  const log = opts.logger ?? (() => {});
  const t0 = Date.now();
  const telemetry = (): AgentTelemetry => ({
    durationSec: (Date.now() - t0) / 1000, costUsd: null, webSearch: null, webFetch: null, numTurns: null,
  });
  if (opts.signal?.aborted) return { kind: "canceled", telemetry: telemetry() };

  const outputFile = path.join(os.tmpdir(), `aside-chat-${randomUUID()}.txt`);
  const model = process.env.ASIDE_CODEX_MODEL?.trim() || undefined;
  const reasoningEffort = process.env.ASIDE_CODEX_REASONING || "low";
  const search = process.env.ASIDE_CODEX_SEARCH !== "0";
  const args = opts.call.mode === "first"
    ? buildChatFirstArgs({ outputFile, cwd: opts.cwd ?? process.cwd(), model, reasoningEffort, search })
    : buildChatResumeArgs({ outputFile, sessionId: opts.call.sessionId, model, reasoningEffort, search });

  log(`chat spawn ${opts.call.mode} (prompt ${opts.call.prompt.length} chars, reasoning ${reasoningEffort})`);
  return await new Promise<ChatRunResult>((resolve) => {
    const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = ""; let stderr = ""; let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => { try { fs.unlinkSync(outputFile); } catch {} };
    const finish = (r: ChatRunResult) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      cleanup();
      resolve(r);
    };
    const onAbort = () => {
      terminateChild(child);
      log("chat canceled by user");
      finish({ kind: "canceled", telemetry: telemetry() });
    };
    timer = setTimeout(() => {
      terminateChild(child);
      log(`chat timeout after ${Math.round((Date.now() - t0) / 1000)}s`);
      finish({ kind: "timeout", telemetry: telemetry() });
    }, timeout);
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", b => { stdout += b.toString(); });
    child.stderr.on("data", b => { stderr += b.toString(); });
    child.stdin.on("error", () => {});
    try { child.stdin.write(opts.call.prompt); child.stdin.end(); } catch {}
    child.on("error", (e) => finish({ kind: "exit-error", code: -1, rawStderr: String(e), telemetry: telemetry() }));
    child.on("close", (code) => {
      if (settled) return;
      let finalMessage = "";
      try { finalMessage = fs.readFileSync(outputFile, "utf8").trim(); } catch {}
      const combined = `${stderr}\n${stdout}\n${finalMessage}`;
      if (code !== 0 && isAuthErrorText(combined)) {
        log(`chat AUTH ERROR: ${combined.slice(0, 200)}`);
        finish({ kind: "auth-error", message: combined.slice(0, 400), telemetry: telemetry() });
        return;
      }
      if (code !== 0) {
        log(`chat exit ${code}; stderr=${JSON.stringify(stderr.slice(0, 400))}`);
        finish({ kind: "exit-error", code: code ?? -1, rawStderr: stderr.slice(0, 800), telemetry: telemetry() });
        return;
      }
      const answer = finalMessage || lastAgentMessage(stdout) || "";
      if (!answer) {
        finish({ kind: "exit-error", code: 0, rawStderr: "empty-answer", telemetry: telemetry() });
        return;
      }
      log(`chat ok (${opts.call.mode}, ${Math.round((Date.now() - t0) / 1000)}s)`);
      finish({ kind: "ok", answer, threadId: parseThreadId(stdout), telemetry: telemetry() });
    });
  });
};
