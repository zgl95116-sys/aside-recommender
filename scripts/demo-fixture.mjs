import fs from "node:fs";
import path from "node:path";

export function repoRoot() {
  return process.cwd();
}

export function demoPaths(root = repoRoot()) {
  const demoRoot = path.join(root, ".aside-demo");
  return {
    demoRoot,
    dataDir: path.join(demoRoot, "data"),
    summaryDir: path.join(demoRoot, "summaries"),
    memorySummaryFile: path.join(demoRoot, "memory_summary.md"),
    envFile: path.join(root, ".env.demo"),
  };
}

function writeIfMissing(file, content) {
  if (fs.existsSync(file)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return true;
}

function sampleCards(now = new Date()) {
  const base = now.getTime();
  const cards = [
    {
      sceneId: "scene-ai-frontier",
      sceneName: "AI frontier",
      title: "Agent tooling release watch",
      summary: "A concrete frontier update worth checking before you return to implementation.",
      url: "https://openai.com/",
      whyRelevant: "You are setting up an agent-driven recommender.",
      tags: ["agents", "tooling"],
      sourceType: "news",
    },
    {
      sceneId: "scene-current-task",
      sceneName: "Current task helper",
      title: "Open-source readiness checklist",
      summary: "Run tests, scan for private paths, verify .env.example, and check README setup steps.",
      url: "file:///tmp/aside-open-source-checklist.md",
      whyRelevant: "The current task is preparing a public repo.",
      tags: ["setup", "open-source"],
      sourceType: "other",
    },
  ];

  return cards.map((card, i) => ({
    id: `demo-${i + 1}`,
    createdAt: new Date(base - i * 10 * 60_000).toISOString(),
    triggerSummaryFile: "demo-summary.md",
    ...card,
  }));
}

export function demoAgentBin(root = repoRoot()) {
  // Demo runs against the bundled mock agent by default so a fresh clone
  // needs no AI CLI or account. Set ASIDE_AGENT_BIN to use a real agent.
  return process.env.ASIDE_AGENT_BIN || path.join(root, "scripts", "mock-agent.mjs");
}

export function ensureDemoFixture(root = repoRoot()) {
  const paths = demoPaths(root);
  fs.mkdirSync(paths.dataDir, { recursive: true });
  fs.mkdirSync(paths.summaryDir, { recursive: true });

  writeIfMissing(paths.memorySummaryFile, [
    "# Demo User Profile",
    "",
    "The user is trying OpenAside for the first time.",
    "They care about concrete, timely recommendations and want to avoid repeated generic advice.",
    "",
  ].join("\n"));

  writeIfMissing(path.join(paths.dataDir, "goals.md"), [
    "# Demo Goals",
    "",
    "- Verify that OpenAside can show useful cards.",
    "- Keep recommendations concrete and tied to the current task.",
    "- Avoid committing local data, logs, screenshots, or generated diagnostics.",
    "",
  ].join("\n"));

  const cardsFile = path.join(paths.dataDir, "cards.jsonl");
  if (!fs.existsSync(cardsFile) || fs.readFileSync(cardsFile, "utf8").trim() === "") {
    fs.writeFileSync(cardsFile, sampleCards().map((c) => JSON.stringify(c)).join("\n") + "\n");
  }

  const summaryFile = path.join(
    paths.summaryDir,
    "2000-01-01T00-00-00-demo-10min-memory-summary.md",
  );
  writeIfMissing(summaryFile, [
    "# Demo Screen Summary",
    "",
    "The user is preparing a local desktop recommender for public sharing.",
    "A browser preview is open, tests recently passed, and the README is being reviewed.",
    "",
    "Useful next steps:",
    "",
    "- Check that setup instructions work from a fresh clone.",
    "- Run a repository scan for private paths or generated local artifacts.",
    "- Confirm that demo mode works without a real summary source.",
    "",
  ].join("\n"));

  const agentBin = demoAgentBin(root);
  // Default to the real product form (frameless floating rail). Set
  // ASIDE_DEBUG_WINDOW=1 for a framed window with DevTools.
  const debugWindow = process.env.ASIDE_DEBUG_WINDOW || "0";
  const envText = [
    `ASIDE_DATA_DIR=${paths.dataDir}`,
    `ASIDE_SUMMARY_DIR=${paths.summaryDir}`,
    `ASIDE_MEMORY_SUMMARY_FILE=${paths.memorySummaryFile}`,
    `ASIDE_AGENT_BIN=${agentBin}`,
    `ASIDE_DEBUG_WINDOW=${debugWindow}`,
    "",
  ].join("\n");
  fs.writeFileSync(paths.envFile, envText);

  return { ...paths, summaryFile, env: {
    ASIDE_DATA_DIR: paths.dataDir,
    ASIDE_SUMMARY_DIR: paths.summaryDir,
    ASIDE_MEMORY_SUMMARY_FILE: paths.memorySummaryFile,
    ASIDE_AGENT_BIN: agentBin,
    ASIDE_DEBUG_WINDOW: debugWindow,
  } };
}
