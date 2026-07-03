import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AgentResponse, SourceType } from "@shared/types";
import { CODEX_DEFAULT_TIMEOUT_MS, CODEX_RETRY_WAIT_MS } from "./config";
import { terminateChild } from "./terminateChild";

const VALID_SOURCE_TYPES: SourceType[] = ["paper", "github", "blog", "news", "other"];
export const DISABLED_CODEX_FEATURES = [
  "memories",
  "plugins",
  "apps",
  "chronicle",
  "goals",
  "personality",
  "multi_agent",
  "tool_search",
];

function extractJsonObjectText(text: string): string {
  let inner = text.trim();

  try {
    const env = JSON.parse(inner);
    if (env && typeof env === "object" && typeof env.result === "string") {
      inner = env.result.trim();
    } else {
      return inner;
    }
  } catch { /* not an envelope */ }

  const fenced = inner.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) inner = fenced[1].trim();
  if (inner.startsWith("{")) return inner;

  const start = inner.indexOf("{");
  if (start < 0) throw new Error("json-object-not-found");

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < inner.length; i++) {
    const ch = inner[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return inner.slice(start, i + 1);
    }
  }

  throw new Error("json-object-incomplete");
}

export function parseAgentOutput(stdout: string): AgentResponse {
  return JSON.parse(extractJsonObjectText(stdout)) as AgentResponse;
}

function isSupportedCardUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "file:";
  } catch {
    return false;
  }
}

export function validateAgentResponse(r: unknown): { ok: true; value: AgentResponse } | { ok: false; reason: string } {
  if (!r || typeof r !== "object") return { ok: false, reason: "not-an-object" };
  const o = r as Record<string, unknown>;
  if (typeof o.should_recommend !== "boolean") return { ok: false, reason: "should_recommend-not-bool" };
  if (typeof o.reasoning !== "string") return { ok: false, reason: "reasoning-not-string" };
  if (o.should_recommend === false) {
    if (o.card !== null) return { ok: false, reason: "negative-but-card-not-null" };
    return { ok: true, value: o as unknown as AgentResponse };
  }
  const c = o.card as Record<string, unknown> | null;
  if (!c || typeof c !== "object") return { ok: false, reason: "positive-but-card-missing" };
  for (const k of ["title", "summary", "url", "why_relevant"] as const) {
    if (typeof c[k] !== "string" || !(c[k] as string).trim()) return { ok: false, reason: `${k}-empty` };
  }
  const url = c.url as string;
  if (!isSupportedCardUrl(url)) return { ok: false, reason: "url-not-openable" };
  if (!Array.isArray(c.tags) || !(c.tags as unknown[]).every(t => typeof t === "string"))
    return { ok: false, reason: "tags-bad" };
  if (!VALID_SOURCE_TYPES.includes(c.source_type as SourceType))
    return { ok: false, reason: "source_type-bad" };
  return { ok: true, value: o as unknown as AgentResponse };
}

export type RunAgentOpts = {
  prompt: string;
  timeoutMs?: number;
  codexBin?: string;
  cwd?: string;
  logger?: (line: string) => void;
  /** Accepted for scene compatibility; Codex uses read-only sandbox + --search instead. */
  extraAllowedTools?: string;
  /**
   * Skip AgentResponse card-shape validation. Used by the meta-selector which
   * speaks a different JSON schema. Returns kind:"ok" with `response` set to
   * the raw parsed object (typed loosely as any). Caller is responsible for
   * validating shape themselves.
   */
  skipValidation?: boolean;
};

export type AgentTelemetry = {
  durationSec: number;
  costUsd: number | null;
  webSearch: number | null;
  webFetch: number | null;
  numTurns: number | null;
};

export type RunAgentResult =
  | { kind: "ok"; response: AgentResponse; rawStdout: string; telemetry: AgentTelemetry }
  | { kind: "timeout"; telemetry: AgentTelemetry }
  | { kind: "parse-error"; rawStdout: string; rawStderr: string; error: string; telemetry: AgentTelemetry }
  | { kind: "invalid"; rawStdout: string; reason: string; telemetry: AgentTelemetry }
  | { kind: "exit-error"; code: number; rawStdout: string; rawStderr: string; telemetry: AgentTelemetry }
  | { kind: "auth-error"; httpStatus: number; message: string; telemetry: AgentTelemetry };

export function isAuthErrorText(text: string): boolean {
  return /\b(401|403|unauthorized|forbidden)\b/i.test(text)
    || /not logged in|login required|authenticate|organization has been disabled|account disabled/i.test(text);
}

async function runCodexOnce(opts: RunAgentOpts): Promise<RunAgentResult> {
  const bin = opts.codexBin ?? process.env.ASIDE_AGENT_BIN ?? "codex";
  const timeout = opts.timeoutMs ?? CODEX_DEFAULT_TIMEOUT_MS;
  const log = opts.logger ?? (() => {});
  const outputFile = path.join(os.tmpdir(), `aside-codex-${randomUUID()}.txt`);
  const model = process.env.ASIDE_CODEX_MODEL?.trim() || undefined;
  const reasoningEffort = process.env.ASIDE_CODEX_REASONING || "low";
  const args = [
    ...(process.env.ASIDE_CODEX_SEARCH === "0" ? [] : ["--search"]),
    "--ask-for-approval", "never",
    ...DISABLED_CODEX_FEATURES.flatMap(f => ["--disable", f]),
    "exec",
    "--ignore-user-config",
    "--ignore-rules",
    "--sandbox", "read-only",
    "--skip-git-repo-check",
    "--ephemeral",
    "--color", "never",
    ...(model ? ["-m", model] : []),
    "-c", `model_reasoning_effort="${reasoningEffort}"`,
    "--cd", opts.cwd ?? process.cwd(),
    "--output-last-message", outputFile,
    "-",
  ];
  const t0 = Date.now();
  log(`codex spawn (prompt ${opts.prompt.length} chars, model ${model ?? "codex-default"}, reasoning ${reasoningEffort})`);
  return await new Promise<RunAgentResult>((resolve) => {
    const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = ""; let stderr = "";
    let settled = false;
    const buildTelemetry = (): AgentTelemetry => ({
      durationSec: (Date.now() - t0) / 1000,
      costUsd: null,
      webSearch: null,
      webFetch: null,
      numTurns: null,
    });
    const fmtTelemetry = (t: AgentTelemetry) => `${Math.round(t.durationSec)}s`;
    const readFinalMessage = () => {
      try { return fs.readFileSync(outputFile, "utf8").trim(); }
      catch { return ""; }
    };
    const cleanup = () => {
      try { fs.unlinkSync(outputFile); } catch {}
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      terminateChild(child);
      const t = buildTelemetry();
      log(`codex timeout after ${fmtTelemetry(t)}`);
      cleanup();
      resolve({ kind: "timeout", telemetry: t });
    }, timeout);
    child.stdout.on("data", b => { stdout += b.toString(); });
    child.stderr.on("data", b => { stderr += b.toString(); });
    child.stdin.on("error", () => {});
    try {
      child.stdin.write(opts.prompt);
      child.stdin.end();
    } catch {}
    child.on("error", (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const telemetry = buildTelemetry();
      cleanup();
      resolve({ kind: "exit-error", code: -1, rawStdout: stdout, rawStderr: String(e), telemetry });
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const telemetry = buildTelemetry();
      const finalMessage = readFinalMessage();
      cleanup();
      const raw = finalMessage || stdout;
      const combined = `${stderr}\n${stdout}\n${finalMessage}`;
      if (code !== 0 && isAuthErrorText(combined)) {
        log(`codex AUTH ERROR: ${combined.slice(0, 200)}`);
        resolve({
          kind: "auth-error",
          httpStatus: /\b403\b/.test(combined) ? 403 : /\b401\b/.test(combined) ? 401 : 0,
          message: combined.slice(0, 400),
          telemetry,
        });
        return;
      }
      if (code !== 0) {
        log(`codex exit ${code} ${fmtTelemetry(telemetry)}; stderr=${JSON.stringify(stderr.slice(0,400))}; stdout=${JSON.stringify(stdout.slice(0,400))}`);
        resolve({ kind: "exit-error", code: code ?? -1, rawStdout: raw, rawStderr: stderr, telemetry });
        return;
      }
      log(`codex returned ${fmtTelemetry(telemetry)}`);
      let parsed: any;
      try { parsed = parseAgentOutput(raw); }
      catch (e) {
        log(`codex parse-error: ${String(e).slice(0,200)}`);
        resolve({ kind: "parse-error", rawStdout: raw, rawStderr: stderr, error: String(e), telemetry });
        return;
      }
      if (opts.skipValidation) {
        log(`codex ok (raw, ${fmtTelemetry(telemetry)})`);
        resolve({ kind: "ok", response: parsed as AgentResponse, rawStdout: raw, telemetry });
        return;
      }
      const v = validateAgentResponse(parsed);
      if (!v.ok) {
        log(`codex invalid: ${v.reason}; parsed: ${JSON.stringify(parsed).slice(0,200)}`);
        resolve({ kind: "invalid", rawStdout: raw, reason: v.reason, telemetry });
        return;
      }
      const summary = v.value.should_recommend
        ? `RECOMMEND title="${v.value.card?.title?.slice(0,40)}" url=${v.value.card?.url}`
        : `NO_RECOMMEND reasoning="${v.value.reasoning?.slice(0,100)}"`;
      log(`codex ok: ${summary}`);
      resolve({ kind: "ok", response: v.value, rawStdout: raw, telemetry });
    });
  });
}

// Public wrapper with a small retry for transient CLI/model output failures.
// Auth failures are surfaced immediately so the app-level circuit breaker can
// stop the loop without paying for repeated Codex sessions.
export async function runCodex(opts: RunAgentOpts): Promise<RunAgentResult> {
  const log = opts.logger ?? (() => {});
  const first = await runCodexOnce(opts);
  if (first.kind === "ok" || first.kind === "invalid" || first.kind === "timeout" || first.kind === "auth-error") {
    return first;
  }

  const waitMs = first.kind === "parse-error" || first.kind === "exit-error" ? CODEX_RETRY_WAIT_MS : 0;
  if (waitMs === 0) return first;

  log(`codex retry #1: first attempt was ${first.kind}, waiting ${waitMs / 1000}s`);
  await new Promise((r) => setTimeout(r, waitMs));
  const second = await runCodexOnce(opts);
  if (second.kind === "ok") log(`codex retry #1 SUCCESS after ${first.kind}`);
  else log(`codex retry #1 also failed: ${second.kind}`);
  return second;
}
