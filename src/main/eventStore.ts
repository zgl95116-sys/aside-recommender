import fs from "node:fs";
import path from "node:path";
import type { CardViewEvent } from "@shared/types";
import { readJsonlFile } from "./jsonl";

export class EventStore {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, "");
  }
  append(e: CardViewEvent) {
    fs.appendFileSync(this.file, JSON.stringify(e) + "\n");
  }
  all(): CardViewEvent[] {
    return readJsonlFile<CardViewEvent>(this.file);
  }
}

/** Total content-view ms per card, counting only events at/after `sinceMs`. */
export function viewMsByCard(events: CardViewEvent[], sinceMs = 0): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) {
    if (e.type !== "viewed") continue;
    if (new Date(e.at).getTime() < sinceMs) continue;
    out.set(e.cardId, (out.get(e.cardId) ?? 0) + e.ms);
  }
  return out;
}
