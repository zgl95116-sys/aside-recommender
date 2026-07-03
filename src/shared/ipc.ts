import type { Card, Scene, RecommenderStatus, RecommenderMetrics, DislikeReasonCode, ChatTurn, ChatAskResult } from "./types";

export type AsideAPI = {
  // queries
  listScenes: () => Promise<Scene[]>;
  readGoals: () => Promise<string>;
  history: (limit: number) => Promise<Card[]>;
  status: () => Promise<RecommenderStatus>;
  metrics: () => Promise<RecommenderMetrics>;
  // mutations
  upsertScene: (s: Omit<Scene, "id"> & { id?: string }) => Promise<Scene>;
  deleteScene: (id: string) => Promise<void>;
  writeGoals: (content: string) => Promise<void>;
  openCard: (cardId: string) => Promise<void>;
  dislikeCard: (cardId: string, reason?: string, reasonCode?: DislikeReasonCode) => Promise<void>;
  skipCard: (cardId: string) => Promise<void>;
  recordCardView: (cardId: string, ms: number, surface: "preview" | "panel") => Promise<void>;
  runNow: (sceneId: string) => Promise<{ ok: boolean; detail?: string }>;
  openUrl: (url: string) => Promise<void>;
  // card chat
  chatHistory: (cardId: string) => Promise<ChatTurn[]>;
  chatAsk: (cardId: string, question: string) => Promise<ChatAskResult>;
  chatCancel: (cardId: string) => Promise<void>;
  // window (renderer-driven dynamic sizing, anchored bottom-right)
  setWindowBounds: (w: number, h: number) => Promise<void>;
  setStashed: (stashed: boolean) => Promise<void>;
  // subscriptions
  onCard: (cb: (card: Card) => void) => () => void;
  onStatus: (cb: (s: RecommenderStatus) => void) => () => void;
};
