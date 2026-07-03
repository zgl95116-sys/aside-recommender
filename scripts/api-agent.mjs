#!/usr/bin/env node
// API bridge agent. Speaks the same argv protocol as Codex CLI (the contract
// OpenAside's engines already use: stdin prompt, -i images,
// --output-last-message, `exec` / `exec resume <sessionId>`, thread.started
// JSONL on stdout) but fulfills calls via direct HTTP to a model API.
//
//   ASIDE_AGENT_BIN=/path/to/scripts/api-agent.mjs
//
// gives the recommender, meta-selector, chat (with resume), distillation,
// and the screen-summary source a direct-API backend — no agent CLI needed.
//
// Env:
//   ASIDE_API_KEY      API key (falls back to ANTHROPIC_API_KEY / OPENAI_API_KEY)
//   ASIDE_API_MODEL    model id             (default claude-opus-4-8)
//   ASIDE_API_BASE     endpoint base URL    (default https://api.anthropic.com)
//   ASIDE_API_FLAVOR   anthropic | openai   (default: openai if base or model
//                      looks OpenAI-ish, else anthropic)
//   ASIDE_API_MAX_TOKENS  max output tokens (default 4096)
//
// Chat resume: conversation history is stored per session under
// ASIDE_DATA_DIR/api-sessions/<id>.json and replayed on `exec resume`.
// These files contain your questions and answers — they live inside your
// data dir and are covered by the same privacy expectations.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

// ── Pure helpers (unit-tested) ──────────────────────────────────────────────

// Flags whose value we must skip while scanning the codex-style argv.
const VALUE_FLAGS = new Set([
  "--ask-for-approval", "--sandbox", "--color", "-c", "--cd", "-m",
  "--output-last-message", "-i", "--image", "--disable",
]);

export function parseAgentArgv(args) {
  const out = { mode: "exec", sessionId: null, outputFile: null, images: [], emitThread: false };
  const positionals = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--output-last-message") { out.outputFile = args[++i]; continue; }
    if (a === "-i" || a === "--image") { out.images.push(args[++i]); continue; }
    if (a === "--json") { out.emitThread = true; continue; }
    if (VALUE_FLAGS.has(a)) { i++; continue; }
    if (a.startsWith("-") && a !== "-") continue;
    positionals.push(a);
  }
  // positionals: ["exec", "-"] or ["exec", "resume", "<sessionId>", "-"]
  if (positionals[0] === "exec" && positionals[1] === "resume") {
    out.mode = "resume";
    out.sessionId = positionals[2] !== "-" ? positionals[2] : null;
  }
  return out;
}

const MEDIA_TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" };

function imagePart(file) {
  const mediaType = MEDIA_TYPES[path.extname(file).toLowerCase()] ?? "image/jpeg";
  const data = fs.readFileSync(file).toString("base64");
  return { mediaType, data };
}

export function buildAnthropicRequest({ baseUrl, apiKey, model, maxTokens, prompt, images, history }) {
  const content = [
    ...images.map(f => {
      const { mediaType, data } = imagePart(f);
      return { type: "image", source: { type: "base64", media_type: mediaType, data } };
    }),
    { type: "text", text: prompt },
  ];
  return {
    url: `${baseUrl.replace(/\/$/, "")}/v1/messages`,
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [...history, { role: "user", content }],
    }),
  };
}

export function buildOpenAIRequest({ baseUrl, apiKey, model, maxTokens, prompt, images, history }) {
  const content = [
    ...images.map(f => {
      const { mediaType, data } = imagePart(f);
      return { type: "image_url", image_url: { url: `data:${mediaType};base64,${data}` } };
    }),
    { type: "text", text: prompt },
  ];
  return {
    url: `${baseUrl.replace(/\/$/, "")}/chat/completions`,
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [...history, { role: "user", content }],
    }),
  };
}

export function extractAnthropicText(json) {
  if (json.stop_reason === "refusal") {
    throw new Error("model refused the request (stop_reason: refusal)");
  }
  const text = (json.content ?? [])
    .filter(b => b.type === "text" && b.text)
    .map(b => b.text)
    .join("\n");
  if (!text) throw new Error("empty response from API");
  return text;
}

export function extractOpenAIText(json) {
  const text = json.choices?.[0]?.message?.content;
  if (!text) throw new Error("empty response from API");
  return text;
}

// ── Config & session store ──────────────────────────────────────────────────

function expandHome(p) {
  if (p === "~") return os.homedir();
  if (p?.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

function config() {
  const baseUrl = process.env.ASIDE_API_BASE || "https://api.anthropic.com";
  const model = process.env.ASIDE_API_MODEL || "claude-opus-4-8";
  let flavor = process.env.ASIDE_API_FLAVOR;
  if (!flavor) {
    flavor = /openai|gpt/i.test(baseUrl + model) ? "openai" : "anthropic";
  }
  const apiKey = process.env.ASIDE_API_KEY
    || (flavor === "anthropic" ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY);
  if (!apiKey) {
    throw new Error("no API key: set ASIDE_API_KEY (or ANTHROPIC_API_KEY / OPENAI_API_KEY)");
  }
  return {
    baseUrl, model, flavor, apiKey,
    maxTokens: Number(process.env.ASIDE_API_MAX_TOKENS || 4096),
  };
}

function sessionsDir() {
  return path.join(path.resolve(expandHome(process.env.ASIDE_DATA_DIR || "~/.aside")), "api-sessions");
}

function loadHistory(sessionId) {
  try {
    return JSON.parse(fs.readFileSync(path.join(sessionsDir(), `${sessionId}.json`), "utf8"));
  } catch {
    return [];
  }
}

function saveHistory(sessionId, history) {
  fs.mkdirSync(sessionsDir(), { recursive: true });
  fs.writeFileSync(path.join(sessionsDir(), `${sessionId}.json`), JSON.stringify(history, null, 2));
}

// ── Main ────────────────────────────────────────────────────────────────────

async function callApi(cfg, { prompt, images, history }) {
  const build = cfg.flavor === "openai" ? buildOpenAIRequest : buildAnthropicRequest;
  const req = build({ ...cfg, prompt, images, history });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9 * 60_000);
  try {
    const res = await fetch(req.url, {
      method: "POST", headers: req.headers, body: req.body, signal: controller.signal,
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 400);
      // Keep the status code in the message: the engines classify 401/403
      // text as auth errors.
      throw new Error(`API error ${res.status}${res.status === 401 ? " unauthorized" : res.status === 403 ? " forbidden" : ""}: ${detail}`);
    }
    const json = await res.json();
    return cfg.flavor === "openai" ? extractOpenAIText(json) : extractAnthropicText(json);
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--version")) {
    process.stdout.write("api-agent 1.0.0 (OpenAside direct-API bridge)\n");
    return;
  }
  const parsed = parseAgentArgv(args);
  const cfg = config();
  const prompt = fs.readFileSync(0, "utf8");

  let history = [];
  let sessionId = parsed.sessionId;
  if (parsed.mode === "resume" && sessionId) {
    history = loadHistory(sessionId);
  } else if (parsed.emitThread) {
    sessionId = `api-${randomUUID()}`;
    process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: sessionId }) + "\n");
  }

  const answer = await callApi(cfg, { prompt, images: parsed.images, history });

  if (parsed.outputFile) fs.writeFileSync(parsed.outputFile, answer);
  else process.stdout.write(answer + "\n");

  if (sessionId && (parsed.emitThread || parsed.mode === "resume")) {
    // Persist text-only turns (images are not needed for chat continuity).
    saveHistory(sessionId, [...history, { role: "user", content: prompt }, { role: "assistant", content: answer }]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(String(e?.message ?? e)); process.exit(1); });
}
