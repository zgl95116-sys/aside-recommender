#!/usr/bin/env node
// First-run setup wizard: four questions → .env + seeded goals → doctor.
//
//   npm run setup            # interactive
//   npm run setup -- --no-doctor   # skip the doctor pass (used by tests)
//
// Answers map to env keys; the wizard merges into an existing .env (backing
// it up to .env.bak) rather than clobbering it.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

const CHRONICLE_DIR = "~/.codex/memories/extensions/chronicle/resources";

// ── Pure helpers (unit-tested) ──────────────────────────────────────────────

// Merge key=value updates into an existing .env text: update keys in place,
// append missing ones, keep comments and unrelated keys.
export function mergeEnv(existingText, updates) {
  const lines = existingText ? existingText.split("\n") : [];
  const remaining = { ...updates };
  const out = lines.map(line => {
    const m = line.match(/^([A-Z0-9_]+)=/);
    if (m && m[1] in remaining) {
      const v = remaining[m[1]];
      delete remaining[m[1]];
      return `${m[1]}=${v}`;
    }
    return line;
  });
  while (out.length && out[out.length - 1] === "") out.pop();
  for (const [k, v] of Object.entries(remaining)) out.push(`${k}=${v}`);
  return out.join("\n") + "\n";
}

export function planFromAnswers(a) {
  const env = {};
  const notes = [];

  if (a.source === "builtin") {
    env.ASIDE_SUMMARY_DIR = "~/.aside/summaries";
    notes.push("Start the built-in source with: npm run summaries:screen");
    notes.push("macOS: grant your terminal Screen Recording + Accessibility permissions (System Settings → Privacy & Security).");
  } else if (a.source === "chronicle") {
    env.ASIDE_SUMMARY_DIR = CHRONICLE_DIR;
  } else {
    env.ASIDE_SUMMARY_DIR = a.customDir;
    notes.push("Any tool that writes time-sortable *-10min-memory-summary.md files there will feed OpenAside.");
  }

  if (a.backend === "codex") {
    env.ASIDE_AGENT_BIN = "codex";
    notes.push("Make sure Codex CLI is installed and logged in (codex --version).");
  } else if (a.backend === "claude") {
    env.ASIDE_AGENT_BIN = "./scripts/claude-agent.mjs";
    notes.push("Make sure Claude Code CLI is installed and logged in (claude --version).");
  } else if (a.backend === "mock") {
    env.ASIDE_AGENT_BIN = "./scripts/mock-agent.mjs";
    notes.push("Mock backend produces canned cards — switch later via npm run setup.");
  } else {
    env.ASIDE_AGENT_BIN = "./scripts/api-agent.mjs";
    env.ASIDE_API_FLAVOR = a.backend === "api-openai" ? "openai" : "anthropic";
    if (a.apiKey) env.ASIDE_API_KEY = a.apiKey;
    else notes.push("Set ASIDE_API_KEY in .env before running for real.");
    if (a.apiBase) env.ASIDE_API_BASE = a.apiBase;
    if (a.apiModel) env.ASIDE_API_MODEL = a.apiModel;
    notes.push("Direct API mode has no web search — cards lean on the model's knowledge.");
  }

  if (a.lang && a.lang !== "zh") env.ASIDE_OUTPUT_LANG = a.lang;

  return { env, goal: a.goal?.trim() || null, notes };
}

// ── Interactive I/O ─────────────────────────────────────────────────────────

// readline discards buffered lines that arrive while no question is pending
// (the piped-stdin case), so keep our own line queue.
function lineReader() {
  const rl = readline.createInterface({ input: process.stdin });
  const queue = [];
  const waiters = [];
  let closed = false;
  rl.on("line", l => {
    const w = waiters.shift();
    if (w) w(l); else queue.push(l);
  });
  rl.on("close", () => {
    closed = true;
    waiters.splice(0).forEach(w => w(""));
  });
  return {
    async ask(prompt) {
      process.stdout.write(prompt);
      if (queue.length) return queue.shift().trim();
      if (closed) return "";
      const line = await new Promise(r => waiters.push(r));
      return line.trim();
    },
    close() { rl.close(); },
  };
}

async function choose(reader, title, options) {
  console.log(`\n${title}`);
  options.forEach((o, i) => console.log(`  ${i + 1}. ${o.label}`));
  for (;;) {
    const raw = await reader.ask(`> [1-${options.length}] (default 1): `);
    if (!raw) return options[0].value;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= options.length) return options[n - 1].value;
    console.log("Please enter a number from the list.");
  }
}

function expandHome(p) {
  if (p === "~") return os.homedir();
  if (p?.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

async function main() {
  const reader = lineReader();
  console.log("OpenAside setup — four quick questions.\n(Just try it first? Ctrl+C and run: npm run demo)");

  const source = await choose(reader, "1/4 Where do your screen-memory summaries come from?", [
    { label: "Built-in screen source (screenshots + your AI backend; recommended)", value: "builtin" },
    { label: "Chronicle (Codex Desktop extension)", value: "chronicle" },
    { label: "A custom directory (bring your own tool)", value: "custom" },
  ]);
  const customDir = source === "custom" ? await reader.ask("   Summary directory path: ") : undefined;

  const backend = await choose(reader, "2/4 Which AI backend should generate cards?", [
    { label: "Codex CLI (needs codex installed + logged in; has web search)", value: "codex" },
    { label: "Claude Code CLI (needs claude installed + logged in; has web search)", value: "claude" },
    { label: "Direct API — Anthropic", value: "api-anthropic" },
    { label: "Direct API — OpenAI-compatible endpoint", value: "api-openai" },
    { label: "Mock (no account; canned demo cards)", value: "mock" },
  ]);
  let apiKey, apiBase, apiModel;
  if (backend.startsWith("api-")) {
    apiKey = await reader.ask("   API key (stored in .env; leave empty to fill in later): ");
    if (backend === "api-openai") {
      apiBase = await reader.ask("   API base URL (e.g. https://api.openai.com/v1): ");
      apiModel = await reader.ask("   Model id: ");
    }
  }

  const lang = await choose(reader, "3/4 Card language?", [
    { label: "中文 (default)", value: "zh" },
    { label: "English", value: "en" },
  ]);

  const goal = await reader.ask("\n4/4 One line about what you're working on these weeks (seeds your goals; empty to skip):\n> ");
  reader.close();

  const plan = planFromAnswers({ source, customDir, backend, apiKey, apiBase, apiModel, lang, goal });

  // Write .env (merge + backup).
  const envFile = path.resolve(".env");
  const existing = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
  if (existing) fs.writeFileSync(`${envFile}.bak`, existing);
  fs.writeFileSync(envFile, mergeEnv(existing, plan.env));
  console.log(`\nWrote ${envFile}${existing ? " (previous saved to .env.bak)" : ""}`);

  // Seed goals.md only if missing or empty — never overwrite real goals.
  if (plan.goal) {
    const dataDir = path.resolve(expandHome(process.env.ASIDE_DATA_DIR || "~/.aside"));
    const goalsFile = path.join(dataDir, "goals.md");
    const current = fs.existsSync(goalsFile) ? fs.readFileSync(goalsFile, "utf8").trim() : "";
    if (!current) {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(goalsFile, `# Goals\n\n- ${plan.goal}\n`);
      console.log(`Seeded ${goalsFile}`);
    } else {
      console.log("goals.md already has content — left untouched.");
    }
  }

  for (const n of plan.notes) console.log(`• ${n}`);

  if (!process.argv.includes("--no-doctor")) {
    console.log("\nRunning doctor to verify the setup…\n");
    await new Promise(resolve => {
      const child = spawn(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname), "doctor.mjs")], { stdio: "inherit" });
      child.on("close", resolve);
    });
  }
  console.log("\nNext: npm run dev  (the rail appears near the bottom-right of your screen)");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(String(e?.message ?? e)); process.exit(1); });
}
