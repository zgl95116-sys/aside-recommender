import fs from "node:fs";
import path from "node:path";
import type { Card } from "@shared/types";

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
    if (this.read().lastProcessedSummaryFile === base) return true;
    return recentCards.some(c => c.triggerSummaryFile === base);
  }

  mark(summaryFile: string, now = new Date()) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const payload: SummaryCursor = {
      lastProcessedSummaryFile: path.basename(summaryFile),
      updatedAt: now.toISOString(),
    };
    fs.writeFileSync(this.file, `${JSON.stringify(payload, null, 2)}\n`);
  }
}
