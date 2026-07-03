// Orchestrates one card-chat turn: first-turn full context vs resumed session,
// freshness injection, one-shot rebuild when the codex session is lost, and
// per-card inflight/cancel. Persistence rule: the user+assistant turn pair is
// appended only on success, so a retry never duplicates the user turn.

import type { Card, ChatAskResult, ChatTurn } from "@shared/types";
import type { ChatStore } from "./chatStore";
import type { ChatRunResult, RunChat } from "./chatEngine";
import type { ChatContext } from "./chatContext";
import { buildChatFirstPrompt, buildChatFreshnessBlock } from "./prompts";
import { CHAT_FRESHNESS_CHARS, CHAT_REBUILD_MAX_TURNS, CHAT_REBUILD_TURN_CHARS } from "./config";

export type ChatServiceOpts = {
  findCard: (cardId: string) => Card | undefined;
  chats: ChatStore;
  buildContext: (card: Card) => ChatContext;
  /** Newest chronicle summary ({basename, content}) or null. */
  readLatestSummary: () => { file: string; content: string } | null;
  runChat: RunChat;
  logger?: (line: string) => void;
  now?: () => Date;
};

function clamp(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + "\n…[truncated]" : s;
}

export class ChatService {
  private inflight = new Map<string, AbortController>();

  constructor(private opts: ChatServiceOpts) {}

  cancel(cardId: string): void {
    this.inflight.get(cardId)?.abort();
  }

  async ask(cardId: string, question: string): Promise<ChatAskResult> {
    const log = this.opts.logger ?? (() => {});
    const q = question.trim();
    if (!q) return { kind: "exit-error", message: "empty-question" };
    const card = this.opts.findCard(cardId);
    if (!card) return { kind: "card-not-found" };
    if (this.inflight.has(cardId)) return { kind: "busy" };

    const ac = new AbortController();
    this.inflight.set(cardId, ac);
    const t0 = Date.now();
    try {
      const sessionId = this.opts.chats.currentSessionId(cardId);
      let res: ChatRunResult;
      let usedSessionId: string | null;
      let latestSummaryFile: string | null;

      if (!sessionId) {
        const ctx = this.opts.buildContext(card);
        latestSummaryFile = ctx.latestSummaryFile;
        res = await this.opts.runChat({
          call: { mode: "first", prompt: buildChatFirstPrompt(ctx, q) },
          signal: ac.signal, logger: log,
        });
        usedSessionId = res.kind === "ok" ? res.threadId : null;
      } else {
        const latest = this.opts.readLatestSummary();
        const seen = this.opts.chats.lastSeenSummaryFile(cardId);
        latestSummaryFile = latest?.file ?? seen;
        const freshness = latest && latest.file !== seen
          ? buildChatFreshnessBlock({ file: latest.file, content: clamp(latest.content, CHAT_FRESHNESS_CHARS) }) + "\n"
          : "";
        res = await this.opts.runChat({
          call: { mode: "resume", sessionId, prompt: freshness + q },
          signal: ac.signal, logger: log,
        });
        usedSessionId = sessionId;
        if (res.kind === "exit-error") {
          // Session file likely rotated away — rebuild once with the transcript.
          log(`chat resume failed (${res.rawStderr.slice(0, 120)}); rebuilding session for card ${cardId}`);
          const ctx = this.opts.buildContext(card);
          latestSummaryFile = ctx.latestSummaryFile;
          const transcript = this.opts.chats.historyFor(cardId)
            .slice(-CHAT_REBUILD_MAX_TURNS)
            .map(t => `${t.role === "user" ? "用户" : "你"}: ${clamp(t.text, CHAT_REBUILD_TURN_CHARS)}`)
            .join("\n\n");
          res = await this.opts.runChat({
            call: { mode: "first", prompt: buildChatFirstPrompt(ctx, q, transcript) },
            signal: ac.signal, logger: log,
          });
          usedSessionId = res.kind === "ok" ? res.threadId : null;
        }
      }

      if (res.kind !== "ok") {
        if (res.kind === "canceled") return { kind: "canceled" };
        if (res.kind === "timeout") return { kind: "timeout", message: "codex 超时" };
        if (res.kind === "auth-error") return { kind: "auth-error", message: res.message };
        return { kind: "exit-error", message: res.rawStderr || `exit ${res.code}` };
      }

      const at = (this.opts.now?.() ?? new Date()).toISOString();
      const userTurn: ChatTurn = { cardId, at, role: "user", text: q };
      const answerTurn: ChatTurn = {
        cardId, at, role: "assistant", text: res.answer,
        engine: "codex",
        sessionId: usedSessionId ?? undefined,
        durationMs: Date.now() - t0,
        latestSummaryFile: latestSummaryFile ?? undefined,
      };
      this.opts.chats.append(userTurn);
      this.opts.chats.append(answerTurn);
      return { kind: "ok", turn: answerTurn };
    } finally {
      this.inflight.delete(cardId);
    }
  }
}
