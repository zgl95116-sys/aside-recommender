import fs from "node:fs";
import path from "node:path";
import type { Card, Feedback, SourceType } from "@shared/types";
import { pickRecent } from "./chronicleWatcher";

const EVAL_RE = /评测|测试集|打标|判分|回归|eval|benchmark|bench|judge|rubric|harness/i;
const ASIDE_RE = /Aside|recommendation|推荐信息|推荐页面|Open Aside|ALSO WAITING|localhost/i;
const PROFILE_MAX_CHARS = 2_800;

type CountMap = Record<string, number>;

function countBy<T>(items: T[], pick: (item: T) => string | undefined): CountMap {
  const out: CountMap = {};
  for (const item of items) {
    const key = pick(item);
    if (!key) continue;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

function topEntries(counts: CountMap, limit: number): string[] {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, n]) => `${name} ${n}`);
}

function uniqueRecent<T>(items: T[], pick: (item: T) => string | undefined, limit: number): string[] {
  const out: string[] = [];
  for (const item of [...items].reverse()) {
    const value = pick(item)?.trim();
    if (!value || out.includes(value)) continue;
    out.push(value);
    if (out.length >= limit) break;
  }
  return out;
}

function cardText(c: Card): string {
  return `${c.title}\n${c.summary}\n${c.whyRelevant}\n${c.tags.join(" ")}`;
}

function ratio(n: number, d: number): string {
  return d ? `${Math.round((n / d) * 100)}%` : "0%";
}

function recentCards(cards: Card[], hours: number, now: Date): Card[] {
  const cutoff = now.getTime() - hours * 3600_000;
  return cards.filter(c => new Date(c.createdAt).getTime() >= cutoff);
}

function formatList(items: string[], empty: string): string {
  return items.length ? items.map(x => `- ${x}`).join("\n") : `- ${empty}`;
}

function readChronicleDwell(chronicleDir: string, cards: Card[]): { asideCount: number; matchedTitles: string[] } {
  const files = pickRecent(chronicleDir, 18);
  const recentTitles = cards.slice(-80).map(c => c.title).filter(t => t.length >= 4);
  let asideCount = 0;
  const matched = new Set<string>();

  for (const file of files) {
    let text = "";
    try { text = fs.readFileSync(file, "utf8"); } catch { continue; }
    if (ASIDE_RE.test(text)) asideCount++;
    for (const title of recentTitles) {
      if (text.includes(title)) matched.add(title);
    }
  }

  return { asideCount, matchedTitles: [...matched].slice(-6).reverse() };
}

export function buildPreferenceProfile(opts: {
  cards: Card[];
  feedback: Feedback[];
  chronicleDir: string;
  now?: Date;
}): string {
  const now = opts.now ?? new Date();
  const cards = opts.cards;
  const feedback = opts.feedback;
  const recent24 = recentCards(cards, 24, now);
  const openedIds = new Set(feedback.filter(f => f.action === "opened").map(f => f.cardId));
  const dislikedIds = new Set(feedback.filter(f => f.action === "disliked").map(f => f.cardId));
  const openedCards = cards.filter(c => openedIds.has(c.id));
  const dislikedCards = cards.filter(c => dislikedIds.has(c.id));
  const openedRecent = openedCards.filter(c => now.getTime() - new Date(c.createdAt).getTime() <= 14 * 86400_000);
  const dislikedRecent = dislikedCards.filter(c => now.getTime() - new Date(c.createdAt).getTime() <= 14 * 86400_000);
  const evalish24 = recent24.filter(c => EVAL_RE.test(cardText(c)));
  const dwell = readChronicleDwell(opts.chronicleDir, cards);

  const openedScenes = topEntries(countBy(openedRecent, c => c.sceneName), 4);
  const openedTypes = topEntries(countBy(openedRecent, c => c.sourceType), 4);
  const dislikedTopics = uniqueRecent(dislikedRecent, c => c.title, 5);
  const openedTopics = uniqueRecent(openedRecent, c => c.title, 5);
  const recentScenes = topEntries(countBy(recent24, c => c.sceneName), 6);
  const recentTypes = topEntries(countBy(recent24, c => c.sourceType as SourceType), 5);

  const lines = [
    "# Aside Preference Profile",
    "",
    `Updated: ${now.toISOString()}`,
    "",
    "## Current Taste Rules",
    "- Treat explicit dislike as a hard negative for the same URL/title and a soft negative for the same style.",
    "- Treat open as weak positive; repeated opens across a topic are stronger than one open.",
    "- Maintain topic diversity; if eval/benchmark/judge-style recommendations dominate recently, bias toward AI frontier news, product moves, agent tooling, and practical open-source projects.",
    "- Prefer concrete, recently updated resources with a clear reason the user can use them now.",
    "",
    "## Recent Balance",
    `- Cards in last 24h: ${recent24.length}; eval-ish: ${evalish24.length} (${ratio(evalish24.length, recent24.length)}). Default target eval-ish share <= 35% unless the user is actively asking for eval work.`,
    `- Last 24h scenes: ${recentScenes.join(", ") || "none"}.`,
    `- Last 24h source types: ${recentTypes.join(", ") || "none"}.`,
    "",
    "## Positive Signals",
    `- Opened cards: ${openedCards.length}/${cards.length}; recent opened scenes: ${openedScenes.join(", ") || "none"}.`,
    `- Recent opened source types: ${openedTypes.join(", ") || "none"}.`,
    formatList(openedTopics, "No recent opened topics."),
    "",
    "## Negative Signals",
    `- Disliked cards: ${dislikedCards.length}/${cards.length}.`,
    formatList(dislikedTopics, "No recent disliked topics."),
    "",
    "## Chronicle Dwell Signals",
    `- Aside/recommendation UI appeared in ${dwell.asideCount} of the last 18 Chronicle summaries, roughly ${dwell.asideCount * 10} minutes of visible attention if consecutive.`,
    formatList(dwell.matchedTitles, "No card title was observed inside recent Chronicle summaries."),
    "",
    "## Next Recommendation Bias",
    "- If recent balance is eval-heavy, first try news/product/open-source before another paper or benchmark.",
    "- If Chronicle shows the user lingering on a card title, treat that topic as higher interest for the next few rounds.",
    "- If a recommendation page is visible but not opened, avoid assuming approval; wait for open/dislike or repeated dwell.",
  ];

  const text = lines.join("\n").trim() + "\n";
  return text.length > PROFILE_MAX_CHARS ? text.slice(0, PROFILE_MAX_CHARS) + "\n…[truncated]\n" : text;
}

export class PreferenceProfileStore {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, "");
  }

  read(): string {
    try { return fs.readFileSync(this.file, "utf8"); }
    catch { return ""; }
  }

  refresh(opts: { cards: Card[]; feedback: Feedback[]; chronicleDir: string; now?: Date }): string {
    const next = buildPreferenceProfile(opts);
    if (next !== this.read()) fs.writeFileSync(this.file, next);
    return next;
  }
}
