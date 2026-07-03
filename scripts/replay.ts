// Replay the card-generation pipeline for the last K historical (summary,
// scene) pairs and diff old vs new output. Real stores are read-only; the
// sandbox CardStore lives in a temp dir. The meta-selector is NOT replayed.
//
// Usage: npm run replay -- [count]   (default 3; ~1-2 agent calls per pair)

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadDotEnv } from "../src/main/env";
import { SceneStore } from "../src/main/sceneStore";
import { GoalsStore } from "../src/main/goalsStore";
import { FeedbackStore } from "../src/main/feedbackStore";
import { CardStore } from "../src/main/cardStore";
import { Pipeline } from "../src/main/pipeline";
import { runCodex } from "../src/main/recommender";
import { selectReplayPairs, sandboxCardRows, renderReplayReport, type ReplayEntry } from "../src/main/replay";
import {
  asideDir, scenesPath, goalsPath, feedbackPath, cardsPath,
  chronicleResourcesDir, memorySummaryPath, preferenceProfilePath,
} from "../src/main/paths";

loadDotEnv();

const k = Math.max(1, Number(process.argv[2]) || 3);
const scenes = new SceneStore(scenesPath());
const sceneList = scenes.list();
const allCards = new CardStore(cardsPath()).all();
const pairs = selectReplayPairs(allCards, chronicleResourcesDir(), k);
if (!pairs.length) {
  console.error("no historical (summary, scene) pairs to replay — deliver some cards first");
  process.exit(1);
}
console.log(`replaying ${pairs.length} pair(s); ~1-2 agent calls each\n`);

const entries: ReplayEntry[] = [];
for (const pair of pairs) {
  if (!pair.triggerFile) {
    entries.push({ pair, outcome: { kind: "skipped", reason: "summary-missing" } });
    continue;
  }
  const scene = sceneList.find(s => s.id === pair.sceneId);
  if (!scene) {
    entries.push({ pair, outcome: { kind: "skipped", reason: "scene-missing" } });
    continue;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aside-replay-"));
  const sandboxPath = path.join(tmp, "cards.jsonl");
  const rows = sandboxCardRows(allCards, pair.triggerBase);
  fs.writeFileSync(sandboxPath, rows.length ? rows.map(c => JSON.stringify(c)).join("\n") + "\n" : "");
  const pipeline = new Pipeline({
    chronicleDir: chronicleResourcesDir(),
    memorySummaryFile: memorySummaryPath(),
    preferenceProfileFile: preferenceProfilePath(),
    goalsFile: goalsPath(),
    scenes,
    goals: new GoalsStore(goalsPath()),
    feedback: new FeedbackStore(feedbackPath()),
    cards: new CardStore(sandboxPath),
    runAgent: runCodex,
    onCard: () => {},
    logger: line => console.log(`  [log] ${line}`),
  });
  console.log(`▶ ${pair.triggerBase} × ${pair.sceneName}`);
  const outcome = await pipeline.runOnce(scene, pair.triggerFile, { ignoreThrottle: true });
  entries.push({ pair, outcome });
}

const report = renderReplayReport(entries, {
  at: new Date().toISOString(),
  agentBin: process.env.ASIDE_AGENT_BIN?.trim() || "codex",
  requested: k,
});
console.log("\n" + report);

const outDir = path.join(asideDir(), "replays");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `replay-${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
fs.writeFileSync(outFile, report);
console.log(`report written: ${outFile}`);
process.exit(0);
