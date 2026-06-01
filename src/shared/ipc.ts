import type { Card, Scene, RecommenderStatus } from "./types";

export type AsideAPI = {
  // queries
  listScenes: () => Promise<Scene[]>;
  readGoals: () => Promise<string>;
  history: (limit: number) => Promise<Card[]>;
  status: () => Promise<RecommenderStatus>;
  // mutations
  upsertScene: (s: Omit<Scene, "id"> & { id?: string }) => Promise<Scene>;
  deleteScene: (id: string) => Promise<void>;
  writeGoals: (content: string) => Promise<void>;
  openCard: (cardId: string) => Promise<void>;
  dislikeCard: (cardId: string, reason?: string) => Promise<void>;
  runNow: (sceneId: string) => Promise<{ ok: boolean; detail?: string }>;
  // window (renderer-driven dynamic sizing, anchored bottom-right)
  setWindowBounds: (w: number, h: number) => Promise<void>;
  setStashed: (stashed: boolean) => Promise<void>;
  // subscriptions
  onCard: (cb: (card: Card) => void) => () => void;
  onStatus: (cb: (s: RecommenderStatus) => void) => () => void;
};
