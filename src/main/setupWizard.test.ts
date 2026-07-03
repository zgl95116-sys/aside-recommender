import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mergeEnv, planFromAnswers } from "../../scripts/setup-wizard.mjs";

const WIZARD = path.resolve(__dirname, "../../scripts/setup-wizard.mjs");

describe("mergeEnv", () => {
  it("updates existing keys in place and appends new ones", () => {
    const existing = "# comment\nASIDE_AGENT_BIN=codex\nASIDE_CODEX_REASONING=low\n";
    const merged = mergeEnv(existing, { ASIDE_AGENT_BIN: "./scripts/api-agent.mjs", ASIDE_API_KEY: "k" });
    expect(merged).toContain("# comment");
    expect(merged).toContain("ASIDE_AGENT_BIN=./scripts/api-agent.mjs");
    expect(merged).not.toContain("ASIDE_AGENT_BIN=codex");
    expect(merged).toContain("ASIDE_CODEX_REASONING=low");
    expect(merged.trim().endsWith("ASIDE_API_KEY=k")).toBe(true);
  });

  it("works from an empty file", () => {
    expect(mergeEnv("", { A: "1" })).toBe("A=1\n");
  });
});

describe("planFromAnswers", () => {
  it("builtin screen source + anthropic api backend", () => {
    const plan = planFromAnswers({
      source: "builtin", backend: "api-anthropic", apiKey: "sk-x", lang: "en", goal: "ship v1",
    });
    expect(plan.env.ASIDE_SUMMARY_DIR).toBe("~/.aside/summaries");
    expect(plan.env.ASIDE_AGENT_BIN).toBe("./scripts/api-agent.mjs");
    expect(plan.env.ASIDE_API_FLAVOR).toBe("anthropic");
    expect(plan.env.ASIDE_API_KEY).toBe("sk-x");
    expect(plan.env.ASIDE_OUTPUT_LANG).toBe("en");
    expect(plan.goal).toBe("ship v1");
    expect(plan.notes.join(" ")).toMatch(/summaries:screen/);
    expect(plan.notes.join(" ")).toMatch(/Screen Recording/);
  });

  it("claude backend maps to the claude adapter", () => {
    const plan = planFromAnswers({ source: "builtin", backend: "claude", lang: "zh", goal: "" });
    expect(plan.env.ASIDE_AGENT_BIN).toBe("./scripts/claude-agent.mjs");
    expect(plan.notes.join(" ")).toMatch(/claude --version/);
  });

  it("chronicle source + codex backend leaves codex defaults", () => {
    const plan = planFromAnswers({ source: "chronicle", backend: "codex", lang: "zh", goal: "" });
    expect(plan.env.ASIDE_SUMMARY_DIR).toContain(".codex/memories/extensions/chronicle");
    expect(plan.env.ASIDE_AGENT_BIN).toBe("codex");
    expect(plan.env.ASIDE_OUTPUT_LANG).toBeUndefined(); // zh is the default
    expect(plan.env.ASIDE_API_KEY).toBeUndefined();
  });

  it("custom dir + openai-compatible backend", () => {
    const plan = planFromAnswers({
      source: "custom", customDir: "~/my-summaries", backend: "api-openai",
      apiKey: "k", apiBase: "https://relay.example/v1", apiModel: "gpt-x", lang: "zh", goal: "",
    });
    expect(plan.env.ASIDE_SUMMARY_DIR).toBe("~/my-summaries");
    expect(plan.env.ASIDE_API_FLAVOR).toBe("openai");
    expect(plan.env.ASIDE_API_BASE).toBe("https://relay.example/v1");
    expect(plan.env.ASIDE_API_MODEL).toBe("gpt-x");
  });
});

describe("setup wizard E2E (piped answers)", () => {
  it("writes .env and seeds goals from piped input", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-setup-"));
    const dataDir = path.join(dir, "data");
    // answers: source=1 (builtin), backend=1 (codex), lang=1 (zh), goal text
    const answers = "1\n1\n1\nfinish the quarterly report\n";
    const r = await new Promise<{ code: number | null; out: string }>((resolve) => {
      const child = spawn(process.execPath, [WIZARD, "--no-doctor"], {
        cwd: dir,
        env: { ...process.env, ASIDE_DATA_DIR: dataDir },
      });
      let out = "";
      child.stdout.on("data", b => { out += b.toString(); });
      child.stderr.on("data", b => { out += b.toString(); });
      child.stdin.write(answers);
      child.stdin.end();
      child.on("close", code => resolve({ code, out }));
    });
    expect(r.code).toBe(0);
    const env = fs.readFileSync(path.join(dir, ".env"), "utf8");
    expect(env).toContain("ASIDE_SUMMARY_DIR=~/.aside/summaries");
    expect(env).toContain("ASIDE_AGENT_BIN=codex");
    const goals = fs.readFileSync(path.join(dataDir, "goals.md"), "utf8");
    expect(goals).toContain("finish the quarterly report");
  }, 15_000);

  it("backs up an existing .env and preserves unrelated keys", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-setup-"));
    fs.writeFileSync(path.join(dir, ".env"), "MY_CUSTOM=1\nASIDE_AGENT_BIN=old\n");
    const r = await new Promise<number | null>((resolve) => {
      const child = spawn(process.execPath, [WIZARD, "--no-doctor"], {
        cwd: dir,
        env: { ...process.env, ASIDE_DATA_DIR: path.join(dir, "data") },
      });
      child.stdin.write("1\n1\n1\n\n");
      child.stdin.end();
      child.on("close", resolve);
    });
    expect(r).toBe(0);
    const env = fs.readFileSync(path.join(dir, ".env"), "utf8");
    expect(env).toContain("MY_CUSTOM=1");
    expect(env).toContain("ASIDE_AGENT_BIN=codex");
    expect(fs.existsSync(path.join(dir, ".env.bak"))).toBe(true);
  }, 15_000);
});
