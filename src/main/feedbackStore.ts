import fs from "node:fs";
import path from "node:path";
import type { DislikeReasonCode, Feedback } from "@shared/types";
import { DUPLICATE_BLACKLIST_DAYS } from "./config";
import { readJsonlFile } from "./jsonl";
import { atomicWriteFileSync } from "./atomicWrite";

export class FeedbackStore {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, "");
  }
  append(f: Feedback) {
    fs.appendFileSync(this.file, JSON.stringify(f) + "\n");
  }
  /**
   * Backfill the reasonCode/source of one already-appended dislike, matched by
   * cardId+at. Returns true if a row was updated. Rewrites the whole file — the
   * dislike path is low-frequency, so a full rewrite is acceptable.
   */
  updateReasonCode(cardId: string, at: string, code: DislikeReasonCode, source: "user" | "inferred"): boolean {
    const all = this.all();
    let updated = false;
    for (let i = all.length - 1; i >= 0; i--) {
      const f = all[i];
      if (f.cardId === cardId && f.at === at && f.action === "disliked") {
        all[i] = { ...f, reasonCode: code, reasonSource: source };
        updated = true;
        break;
      }
    }
    if (updated) atomicWriteFileSync(this.file, all.map(x => JSON.stringify(x)).join("\n") + "\n");
    return updated;
  }
  all(): Feedback[] {
    return readJsonlFile<Feedback>(this.file);
  }
  recent(n: number): Feedback[] {
    const all = this.all();
    return all.slice(Math.max(0, all.length - n));
  }
  dislikeBlacklist(days: number): { tags: string[]; titles: string[]; urls: string[] } {
    const now = Date.now();
    const items = this.all().filter(f => {
      if (f.action !== "disliked") return false;
      // 时机不对 is a timing complaint, not a content negative — never block.
      if (f.reasonCode === "bad-timing") return false;
      // 重复了 means "I have seen this resource" — remember it much longer.
      const windowDays = f.reasonCode === "duplicate" ? Math.max(days, DUPLICATE_BLACKLIST_DAYS) : days;
      return new Date(f.at).getTime() >= now - windowDays * 86400_000;
    });
    const titles = new Set<string>(); const urls = new Set<string>();
    for (const f of items) {
      titles.add(f.cardSnapshot.title);
      urls.add(f.cardSnapshot.url);
    }
    // Disliked card tags like "OpenAI" or "proactive-agent" are often broad
    // interests, not categories to suppress. Keep tags as soft signal in prompts,
    // but only hard-block exact disliked URLs/titles here.
    return { tags: [], titles: [...titles], urls: [...urls] };
  }
}
