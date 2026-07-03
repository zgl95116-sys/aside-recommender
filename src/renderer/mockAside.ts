// Browser-only mock for window.aside, used to validate UI/animations in a
// real Chromium without launching Electron. Activated by ?mock=1 on the URL.
import type { Card, Scene, RecommenderStatus } from "../shared/types";
import type { AsideAPI } from "../shared/ipc";

const MOCK_CARDS: Card[] = [
  ["AI frontier", "scene-ai-frontier", "OpenAI ships a new agent SDK pattern", "https://openai.com/", "news",
   "Matches your current agent-tooling exploration", ["agents","sdk"]],
  ["Open-source", "scene-github", "Browser-use: browser automation for agents", "https://github.com/browser-use/browser-use", "github",
   "Useful for turning web workflows into agent tasks", ["browser","automation"]],
  ["Current task helper", "scene-current-task", "Local release checklist", "http://localhost:5173/", "other",
   "Your dev server is visible and ready for a quick smoke test", ["local","release"]],
  ["Research", "scene-research", "A practical paper on multimodal UI agents", "https://arxiv.org/", "paper",
   "Connects recent UI-debugging work to a reusable research direction", ["multimodal","ui-agent"]],
  ["Product signal", "scene-product", "A new proactive assistant workflow", "https://www.theverge.com/", "blog",
   "Gives a product reference for passive recommendation UX", ["product","assistant"]],
].map(([sceneName, sceneId, title, url, sourceType, why, tags], i) => ({
  id: `mock-${i}`,
  sceneId: sceneId as string,
  sceneName: sceneName as string,
  createdAt: new Date(Date.now() - i * 11 * 60_000).toISOString(),
  title: title as string,
  summary: `Mock card for testing layout and animation. It simulates a realistic recommendation summary for ${title}.`,
  url: url as string,
  whyRelevant: why as string,
  tags: tags as string[],
  sourceType: sourceType as Card["sourceType"],
  triggerSummaryFile: "mock.md",
}));

const MOCK_SCENES: Scene[] = MOCK_CARDS.map(c => ({
  id: c.sceneId,
  name: c.sceneName,
  prompt: `mock prompt for ${c.sceneName}`,
  enabled: true,
  throttleMinutes: 60,
  dailyCap: 8,
}));

const MOCK_STATUS: RecommenderStatus = {
  chronicleDirExists: true,
  chronicleLatestSummaryFile: "2026-05-25T06-00-00-mock-10min-memory-summary.md",
  chronicleLatestSummaryMtime: new Date().toISOString(),
  chronicleLatestSummaryAgeSec: 42,
  chronicleSummaryFresh: true,
  agentBinaryExists: true,
  lastRoundAt: new Date().toISOString(),
  lastRoundOk: true,
  lastRoundDurationSec: 62,
  lastRoundCostUsd: 0.71,
  today: { day: new Date().toISOString().slice(0, 10), callCount: 12, cardCount: 8, costUsd: 5.4 },
};

const cardListeners = new Set<(c: Card) => void>();

export function installAsideMock() {
  const api: AsideAPI = {
    listScenes: async () => MOCK_SCENES,
    readGoals: async () => "# mock goals\n- Build a useful local recommender\n- Keep recommendations concrete\n- Avoid repeating the same source",
    history: async () => MOCK_CARDS,
    status: async () => MOCK_STATUS,
    metrics: async () => ({
      generatedAt: new Date().toISOString(),
      thisWeek: {
        from: "", to: "", cards: 12, openedCards: 5, effectiveOpenedCards: 3,
        unknownCoverageOpenedCards: 1, dislikedCards: 1, skippedCards: 2, ignoredCards: 4,
        openRate: 5 / 12, effectiveOpenRate: 0.25, dislikeRate: 1 / 12, ignoreRate: 1 / 3,
      },
      lastWeek: {
        from: "", to: "", cards: 9, openedCards: 2, effectiveOpenedCards: 1,
        unknownCoverageOpenedCards: 0, dislikedCards: 2, skippedCards: 1, ignoredCards: 4,
        openRate: 2 / 9, effectiveOpenRate: 1 / 9, dislikeRate: 2 / 9, ignoreRate: 4 / 9,
      },
      scenes: [
        { sceneId: "scene-news", sceneName: "新闻推荐", cards: 8, openedCards: 4, effectiveOpenedCards: 3, dislikedCards: 1, skippedCards: 1 },
        { sceneId: "scene-paper", sceneName: "论文灵感", cards: 4, openedCards: 1, effectiveOpenedCards: 0, dislikedCards: 0, skippedCards: 1 },
      ],
    }),
    upsertScene: async (s) => ({ ...s, id: s.id ?? `scene-${Math.random().toString(36).slice(2,10)}` }),
    deleteScene: async () => {},
    writeGoals: async () => {},
    openCard: async (id) => { console.log("[mock] openCard", id); },
    dislikeCard: async (id, reason, reasonCode) => { console.log("[mock] dislikeCard", id, reason, reasonCode); },
    skipCard: async (id) => { console.log("[mock] skipCard", id); },
    recordCardView: async (id, ms, surface) => { console.log("[mock] recordCardView", id, ms, surface); },
    runNow: async () => ({ ok: true }),
    openUrl: async (url) => { console.log("[mock] openUrl", url); },
    chatHistory: async () => [],
    chatAsk: async () => ({ kind: "busy" }),
    chatCancel: async () => {},
    setWindowBounds: async (w, h) => { console.log("[mock] setWindowBounds", w, h); },
    setStashed: async (s) => { console.log("[mock] setStashed", s); },
    onCard: (cb) => { cardListeners.add(cb); return () => cardListeners.delete(cb); },
    onStatus: () => () => {},
  };
  (window as any).aside = api;
  console.log("[mock] window.aside installed with", MOCK_CARDS.length, "cards");
}
