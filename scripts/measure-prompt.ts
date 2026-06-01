// One-off: load the same context the live pipeline would, print sizes, exit.
import { loadDotEnv } from "../src/main/env";
import { loadContext, buildPrompt } from "../src/main/contextLoader";
import { pickNewest } from "../src/main/chronicleWatcher";
import { SceneStore } from "../src/main/sceneStore";
import { FeedbackStore } from "../src/main/feedbackStore";
import { CardStore } from "../src/main/cardStore";
import {
  chronicleResourcesDir, memorySummaryPath, preferenceProfilePath, goalsPath, scenesPath, feedbackPath, cardsPath,
} from "../src/main/paths";

loadDotEnv();

const scenes = new SceneStore(scenesPath());
const feedback = new FeedbackStore(feedbackPath());
const cards = new CardStore(cardsPath());
const scene = scenes.list().find(s => s.enabled);
if (!scene) { console.error("no enabled scene"); process.exit(1); }
const trigger = pickNewest(chronicleResourcesDir());
if (!trigger) { console.error("no chronicle summary"); process.exit(1); }

const ctx = loadContext({
  chronicleDir: chronicleResourcesDir(),
  memorySummaryFile: memorySummaryPath(),
  preferenceProfileFile: preferenceProfilePath(),
  goalsFile: goalsPath(),
  scene,
  recentFeedback: feedback.recent(20),
  recentCardTitles: cards.recentTitles(20),
  recentCardUrls: cards.recentUrls(30),
  triggerFile: trigger,
});

const prompt = buildPrompt(ctx);

console.log(JSON.stringify({
  scene: scene.name,
  trigger_file: ctx.triggerSummary.file,
  long_term_profile_chars: ctx.longTermProfile.length,
  preference_profile_chars: ctx.preferenceProfile.length,
  explicit_goals_chars: ctx.explicitGoals.length,
  recent_summaries_count: ctx.recentSummaries.length,
  recent_summaries_chars: ctx.recentSummaries.reduce((a, s) => a + s.content.length, 0),
  trigger_summary_chars: ctx.triggerSummary.content.length,
  recent_feedback_count: ctx.recentFeedback.length,
  recent_card_titles_count: ctx.recentCardTitles.length,
  total_prompt_chars: prompt.length,
  approx_tokens: Math.round(prompt.length / 3.6),
}, null, 2));
