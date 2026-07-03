// Module-level chat UI state, outside React. The Panel auto-collapses (and
// unmounts) 600ms after the cursor leaves, while a chat turn takes 30-120s —
// so per-card conversation state must survive unmount/remount. Components
// subscribe via useChat (useSyncExternalStore).

import { useSyncExternalStore } from "react";
import type { ChatAskResult, ChatTurn } from "../shared/types";

export type ChatUiState = {
  turns: ChatTurn[];
  loaded: boolean;
  pending: { question: string; startedAt: number } | null;
  error: string | null;
};

const EMPTY: ChatUiState = { turns: [], loaded: false, pending: null, error: null };
const states = new Map<string, ChatUiState>();
const listeners = new Set<() => void>();

function emit() { for (const l of listeners) l(); }
function patch(cardId: string, p: Partial<ChatUiState>) {
  states.set(cardId, { ...(states.get(cardId) ?? EMPTY), ...p });
  emit();
}

function describeError(r: ChatAskResult): string {
  switch (r.kind) {
    case "timeout": return "codex 超时了，可以重试";
    case "auth-error": return "codex 未登录或认证失败";
    case "card-not-found": return "卡片已不存在";
    case "exit-error": return `codex 出错：${r.message.slice(0, 120)}`;
    default: return "未知错误";
  }
}

export function loadChat(cardId: string): void {
  if (states.get(cardId)?.loaded) return;
  patch(cardId, { loaded: true }); // mark first so concurrent mounts don't double-fetch
  window.aside.chatHistory(cardId)
    .then(turns => patch(cardId, { turns }))
    .catch(() => {});
}

export function askChat(cardId: string, question: string): void {
  const s = states.get(cardId) ?? EMPTY;
  if (s.pending) return;
  patch(cardId, { pending: { question, startedAt: Date.now() }, error: null });
  window.aside.chatAsk(cardId, question)
    .then((r) => {
      const cur = states.get(cardId) ?? EMPTY;
      if (r.kind === "ok") {
        const userTurn: ChatTurn = { cardId, at: r.turn.at, role: "user", text: question };
        patch(cardId, { turns: [...cur.turns, userTurn, r.turn], pending: null, error: null });
      } else if (r.kind === "canceled") {
        patch(cardId, { pending: null });
      } else if (r.kind === "busy") {
        // another in-flight ask owns this card's pending state — leave it be
      } else {
        patch(cardId, { pending: null, error: describeError(r) });
      }
    })
    .catch(() => patch(cardId, { pending: null, error: "IPC 调用失败" }));
}

export function cancelChat(cardId: string): void {
  window.aside.chatCancel(cardId).catch(() => {});
}

export function useChat(cardId: string): ChatUiState {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => states.get(cardId) ?? EMPTY,
  );
}

// test-only helpers
export function _getState(cardId: string): ChatUiState { return states.get(cardId) ?? EMPTY; }
export function _resetForTest(): void { states.clear(); listeners.clear(); }
