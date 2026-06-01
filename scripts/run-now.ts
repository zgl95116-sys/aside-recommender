// One-shot: trigger a real recommendation for one scene + append to the
// configured Aside data directory so the running Electron app picks it up.
//
// Usage: npm run run:now -- [sceneId] [summaryFile]
//   sceneId defaults to the first enabled scene.
//   summaryFile defaults to the newest Chronicle-compatible summary.

import { SceneStore } from "../src/main/sceneStore";
import { loadDotEnv } from "../src/main/env";
import { GoalsStore } from "../src/main/goalsStore";
import { FeedbackStore } from "../src/main/feedbackStore";
import { CardStore } from "../src/main/cardStore";
import { Pipeline } from "../src/main/pipeline";
import { runCodex } from "../src/main/recommender";
import { pickNewest } from "../src/main/chronicleWatcher";
import {
  scenesPath, goalsPath, feedbackPath, cardsPath,
  chronicleResourcesDir, memorySummaryPath, preferenceProfilePath,
} from "../src/main/paths";

loadDotEnv();

const sceneIdArg = process.argv[2];
const triggerArg = process.argv[3];

const scenes = new SceneStore(scenesPath());
const goals = new GoalsStore(goalsPath());
const feedback = new FeedbackStore(feedbackPath());
const cards = new CardStore(cardsPath());

const scene = sceneIdArg
  ? scenes.list().find(s => s.id === sceneIdArg)
  : scenes.list().find(s => s.enabled);
if (!scene) { console.error("no scene found"); process.exit(1); }
const trigger = triggerArg || pickNewest(chronicleResourcesDir());
if (!trigger) { console.error("no chronicle summary"); process.exit(1); }

console.log(`triggering ${scene.name} on ${trigger.split("/").pop()}`);

const pipeline = new Pipeline({
  chronicleDir: chronicleResourcesDir(),
  memorySummaryFile: memorySummaryPath(),
  preferenceProfileFile: preferenceProfilePath(),
  goalsFile: goalsPath(),
  scenes, goals, feedback, cards,
  runAgent: runCodex,
  onCard: (c) => console.log(`CARD: [${c.sceneName}] ${c.title}`),
  logger: line => console.log(`[log] ${line}`),
});

const r = await pipeline.runOnce(scene, trigger, { ignoreThrottle: true });
console.log(`result: ${r.kind}`);
if (r.kind === "card") console.log(`URL: ${r.card.url}`);
process.exit(0);
