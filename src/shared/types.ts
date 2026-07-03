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
  /**
   * The agent's full free-text reasoning from the run that produced this card.
   * Absent on cards created before card-chat shipped — fall back to whyRelevant.
   */
  agentReasoning?: string;
};

export type DislikeReasonCode = "duplicate" | "irrelevant" | "bad-timing" | "too-generic";

export type Feedback = {
  cardId: string;
  sceneId: string;
  at: string;
  action: "opened" | "disliked" | "skipped";
  reason?: string;
  reasonCode?: DislikeReasonCode;
  /** Who set reasonCode: the user tapped it, or inferReasonCode derived it. */
  reasonSource?: "user" | "inferred";
  cardSnapshot: Pick<Card, "title" | "tags" | "sourceType" | "url">;
};

export type CardViewEvent = {
  type: "viewed";
  cardId: string;
  sceneId: string;
  /** ISO time the view session ended. */
  at: string;
  /** Accumulated content-visible ms for this session. */
  ms: number;
  /** Where the content was read: hover preview or expanded panel. */
  surface: "preview" | "panel";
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

export type WeekMetrics = {
  from: string;
  to: string;
  cards: number;                      // delivered cards in window (exposure proxy)
  openedCards: number;                // distinct cards with ≥1 open
  effectiveOpenedCards: number;       // opened with dwell tier sustained|brief
  unknownCoverageOpenedCards: number; // opened but no Chronicle coverage to judge
  dislikedCards: number;
  skippedCards: number;
  ignoredCards: number;               // zero feedback of any kind
  openRate: number | null;            // null when cards === 0 (render as "—")
  effectiveOpenRate: number | null;
  dislikeRate: number | null;
  ignoreRate: number | null;
};

export type SceneMetrics = {
  sceneId: string;
  sceneName: string;
  cards: number;
  openedCards: number;
  effectiveOpenedCards: number;
  dislikedCards: number;
  skippedCards: number;
};

export type RecommenderMetrics = {
  generatedAt: string;
  thisWeek: WeekMetrics;   // [now-7d, now)
  lastWeek: WeekMetrics;   // [now-14d, now-7d)
  scenes: SceneMetrics[];  // last 14d, cards desc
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

export type ChatRole = "user" | "assistant";

export type ChatTurn = {
  cardId: string;
  at: string; // ISO
  role: ChatRole;
  text: string;
  /** assistant turns only: which engine answered. v1 is codex-only. */
  engine?: "codex";
  /** assistant turns only: codex thread id, resumable via `codex exec resume`. */
  sessionId?: string;
  /** assistant turns only: wall-clock latency of this turn. */
  durationMs?: number;
  /** assistant turns only: newest chronicle summary basename seen at answer
   *  time — the resume-freshness check compares against this. */
  latestSummaryFile?: string;
};

export type ChatAskResult =
  | { kind: "ok"; turn: ChatTurn }
  | { kind: "busy" }
  | { kind: "canceled" }
  | { kind: "card-not-found" }
  | { kind: "timeout" | "auth-error" | "exit-error"; message: string };
