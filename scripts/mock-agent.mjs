#!/usr/bin/env node
// Mock agent for demo mode. Speaks just enough of the Codex CLI exec protocol
// that OpenAside works end-to-end without any AI backend or account:
//   - reads the prompt from stdin ("-" arg)
//   - writes its final message to the --output-last-message file
//   - emits a thread.started JSONL event on stdout for chat resume
// Prompt kind is detected from schema markers in the prompt text.

import fs from "node:fs";

const args = process.argv.slice(2);

if (args.includes("--version")) {
  process.stdout.write("mock-agent 1.0.0 (OpenAside demo)\n");
  process.exit(0);
}

const outIdx = args.indexOf("--output-last-message");
const outputFile = outIdx >= 0 ? args[outIdx + 1] : null;

const prompt = fs.readFileSync(0, "utf8");

function emit(finalMessage) {
  if (outputFile) fs.writeFileSync(outputFile, finalMessage);
  else process.stdout.write(finalMessage + "\n");
}

function recommendationResponse() {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return JSON.stringify({
    should_recommend: true,
    reasoning: "Mock agent: always recommends one demo card so the pipeline can be exercised end-to-end.",
    card: {
      title: `Demo card ${stamp}`,
      summary: "A sample recommendation produced by the bundled mock agent. Swap ASIDE_AGENT_BIN to a real agent CLI for live cards.",
      url: `https://example.com/openaside-demo/${stamp}`,
      why_relevant: "Generated from your latest demo summary to show the card flow.",
      tags: ["demo", "mock"],
      source_type: "other",
    },
  });
}

function metaResponse() {
  const ids = [...prompt.matchAll(/^- id=([^\s|]+)/gm)].map(m => m[1]);
  return JSON.stringify({
    reasoning: "Mock agent: fire the first candidate scene.",
    fire: ids.slice(0, 1),
  });
}

function chatResponse() {
  const question = prompt.trim().split("\n").pop()?.slice(0, 120) ?? "";
  return [
    "This is the bundled mock agent, so I can't actually look anything up.",
    `You asked: "${question}"`,
    "Point ASIDE_AGENT_BIN at a real agent CLI (e.g. codex) to chat about cards for real.",
  ].join("\n");
}

if (prompt.includes("should_recommend")) {
  emit(recommendationResponse());
} else if (prompt.includes('"fire"') || prompt.includes("meta-决策器")) {
  emit(metaResponse());
} else {
  process.stdout.write(JSON.stringify({ type: "thread.started", thread_id: `mock-${Date.now().toString(36)}` }) + "\n");
  emit(chatResponse());
}
process.exit(0);
