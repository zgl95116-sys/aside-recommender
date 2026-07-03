import fs from "node:fs";
import { atomicWriteFileSync } from "./atomicWrite";
import path from "node:path";
import type { Card } from "@shared/types";
import { summaryTimestampMs } from "./chronicleWatcher";

type SummaryCursor = {
  lastProcessedSummaryFile?: string;
  updatedAt?: string;
};

export class SummaryCursorStore {
  constructor(private file: string) {}

  read(): SummaryCursor {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  hasHandled(summaryFile: string, recentCards: Pick<Card, "triggerSummaryFile">[] = []): boolean {
    const base = path.basename(summaryFile);
    const cursor = this.read().lastProcessedSummaryFile;
    if (cursor === base) return true;
    const cursorTs = cursor ? summaryTimestampMs(cursor) : null;
    const summaryTs = summaryTimestampMs(base);
    if (cursorTs != null && summaryTs != null && summaryTs <= cursorTs) return true;
    return recentCards.some(c => c.triggerSummaryFile === base);
  }

  mark(summaryFile: string, now = new Date()) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const base = path.basename(summaryFile);
    const current = this.read();
    const currentTs = current.lastProcessedSummaryFile ? summaryTimestampMs(current.lastProcessedSummaryFile) : null;
    const nextTs = summaryTimestampMs(base);
    if (currentTs != null && nextTs != null && nextTs <= currentTs) return;
    const payload: SummaryCursor = {
      lastProcessedSummaryFile: base,
      updatedAt: now.toISOString(),
    };
    atomicWriteFileSync(this.file, `${JSON.stringify(payload, null, 2)}\n`);
  }
}
