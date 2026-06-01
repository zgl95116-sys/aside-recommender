import fs from "node:fs";
import path from "node:path";
import type { Feedback } from "@shared/types";

export class FeedbackStore {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, "");
  }
  append(f: Feedback) {
    fs.appendFileSync(this.file, JSON.stringify(f) + "\n");
  }
  all(): Feedback[] {
    const raw = fs.readFileSync(this.file, "utf8");
    return raw.split("\n").filter(Boolean).map(l => JSON.parse(l) as Feedback);
  }
  recent(n: number): Feedback[] {
    const all = this.all();
    return all.slice(Math.max(0, all.length - n));
  }
  dislikeBlacklist(days: number): { tags: string[]; titles: string[]; urls: string[] } {
    const cutoff = Date.now() - days * 86400_000;
    const items = this.all().filter(f =>
      f.action === "disliked" && new Date(f.at).getTime() >= cutoff
    );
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
