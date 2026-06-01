export type Scene = {
  id: string;
  name: string;
  prompt: string;
  enabled: boolean;
  throttleMinutes: number;
  dailyCap: number;
  /**
   * Optional legacy tool hint for scene-specific external lookups. Codex runs
   * in a read-only sandbox with search enabled, so this is currently advisory.
   */
  extraTools?: string;
};

export type SourceType = "paper" | "github" | "blog" | "news" | "other";

export type Card = {
  id: string;
  sceneId: string;
  sceneName: string;
  createdAt: string;
  title: string;
  summary: string;
  url: string;
  whyRelevant: string;
  tags: string[];
  sourceType: SourceType;
  triggerSummaryFile: string;
};

export type Feedback = {
  cardId: string;
  sceneId: string;
  at: string;
  action: "opened" | "disliked";
  reason?: string;
  cardSnapshot: Pick<Card, "title" | "tags" | "sourceType" | "url">;
};

export type AgentResponseCard = {
  title: string;
  summary: string;
  url: string;
  why_relevant: string;
  tags: string[];
  source_type: SourceType;
};

export type AgentResponse = {
  should_recommend: boolean;
  reasoning: string;
  card: AgentResponseCard | null;
};

export type ContextBundle = {
  longTermProfile: string;     // L0
  preferenceProfile: string;   // L0.2, compact Aside-specific taste profile
  explicitGoals: string;       // L0.5
  recentSummaries: { file: string; content: string }[]; // L1
  pendingSummaries: { file: string; content: string }[]; // unserved context since last card
  triggerSummary: { file: string; content: string };    // L2
  scene: Scene;
  recentFeedback: Feedback[];
  recentCardTitles: string[];
  recentCardUrls: string[];
};

export type DailyTelemetry = {
  day: string;           // YYYY-MM-DD local
  callCount: number;     // agent calls (all outcomes)
  cardCount: number;     // cards actually delivered to UI
  costUsd: number;       // total cost today
};

export type RecommenderStatus = {
  chronicleDirExists: boolean;
  chronicleLatestSummaryFile: string | null;
  chronicleLatestSummaryMtime: string | null;
  chronicleLatestSummaryAgeSec: number | null;
  chronicleSummaryFresh: boolean;
  agentBinaryExists: boolean;
  lastRoundAt: string | null;
  lastRoundOk: boolean | null;
  lastRoundDurationSec: number | null;
  lastRoundCostUsd: number | null;
  today: DailyTelemetry;
};
