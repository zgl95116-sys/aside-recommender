import fs from "node:fs";
import path from "node:path";
import type { ChatTurn } from "@shared/types";
import { readJsonlFile } from "./jsonl";

/**
 * Append-only JSONL log of card-chat turns (~/.aside/chats.jsonl). A card's
 * resumable codex session is derived from its history — the last assistant
 * turn that recorded a sessionId — so there is no separate session-map file.
 */
export class ChatStore {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, "");
  }
  append(t: ChatTurn) {
    fs.appendFileSync(this.file, JSON.stringify(t) + "\n");
  }
  all(): ChatTurn[] {
    return readJsonlFile<ChatTurn>(this.file);
  }
  historyFor(cardId: string): ChatTurn[] {
    return this.all().filter(t => t.cardId === cardId);
  }
  currentSessionId(cardId: string): string | null {
    const h = this.historyFor(cardId);
    for (let i = h.length - 1; i >= 0; i--) {
      const t = h[i];
      if (t.role === "assistant" && t.sessionId) return t.sessionId;
    }
    return null;
  }
  lastSeenSummaryFile(cardId: string): string | null {
    const h = this.historyFor(cardId);
    for (let i = h.length - 1; i >= 0; i--) {
      const t = h[i];
      if (t.role === "assistant" && t.latestSummaryFile) return t.latestSummaryFile;
    }
    return null;
  }
}
