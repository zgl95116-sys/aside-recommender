import fs from "node:fs";
import { atomicWriteFileSync } from "./atomicWrite";
import path from "node:path";
import type { Card, CardViewEvent, ChatTurn, Feedback, SourceType } from "@shared/types";
import { analyzeOpenDwell, type OpenOutcome } from "./dwellSignals";
import { viewMsByCard } from "./eventStore";
import { DWELL_WINDOW_MS, VIEWED_PASS_MS } from "./config";

const EVAL_RE = /评测|测试集|打标|判分|回归|eval|benchmark|bench|judge|rubric|harness/i;
const PROFILE_MAX_CHARS = 5_000;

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

function truncateOnLineBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const lineEnd = cut.lastIndexOf("\n");
  const trimmed = (lineEnd > 0 ? cut.slice(0, lineEnd) : cut).trimEnd();
  return `${trimmed}\n…[truncated]\n`;
}

export function buildPreferenceProfile(opts: {
  cards: Card[];
  feedback: Feedback[];
  events?: CardViewEvent[];
  chatTurns?: ChatTurn[];
  chronicleDir: string;
  now?: Date;
}): string {
  const now = opts.now ?? new Date();
  const cards = opts.cards;
  const feedback = opts.feedback;
  const chatTurns = opts.chatTurns ?? [];

  // Cards the user asked follow-up questions on = strong positive signal.
  // A user turn means they found the card worth digging deeper into.
  const followedUpCardIds = new Set(
    chatTurns.filter(t => t.role === "user").map(t => t.cardId),
  );
  const followedUpCards = cards.filter(c => followedUpCardIds.has(c.id));
  const followedUpRecent = followedUpCards.filter(c =>
    now.getTime() - new Date(c.createdAt).getTime() <= 14 * 86400_000,
  );
  const followedUpScenes = topEntries(countBy(followedUpRecent, c => c.sceneName), 3);
  const followedUpTopics = uniqueRecent(followedUpRecent, c => c.title, 5);

  // Extract question-style signals from user chat turns to hint at depth preference.
  const userQuestions = chatTurns
    .filter(t => t.role === "user")
    .map(t => t.text.trim())
    .filter(Boolean);
  const howToCount = userQuestions.filter(q => /怎么|如何|落地|实现|怎么做|上手|实践/i.test(q)).length;
  const compareCount = userQuestions.filter(q => /对比|比较|区别|vs|和.*比|相比/i.test(q)).length;
  const whyCount = userQuestions.filter(q => /为什么|为啥|原因|原理|底层/i.test(q)).length;
  const questionStyle = (() => {
    const styles: string[] = [];
    if (howToCount >= 2) styles.push("implementation-focused");
    if (compareCount >= 2) styles.push("comparison-oriented");
    if (whyCount >= 2) styles.push("first-principles curious");
    return styles;
  })();
  const recent24 = recentCards(cards, 24, now);
  const openedIds = new Set(feedback.filter(f => f.action === "opened").map(f => f.cardId));
  const dislikedIds = new Set(feedback.filter(f => f.action === "disliked").map(f => f.cardId));
  const openedCards = cards.filter(c => openedIds.has(c.id));
  const dislikedCards = cards.filter(c => dislikedIds.has(c.id));
  const openedRecent = openedCards.filter(c => now.getTime() - new Date(c.createdAt).getTime() <= 14 * 86400_000);
  const dislikedRecent = dislikedCards.filter(c => now.getTime() - new Date(c.createdAt).getTime() <= 14 * 86400_000);
  const evalish24 = recent24.filter(c => EVAL_RE.test(cardText(c)));

  // Implicit signals: post-open dwell tiers from Chronicle, content-view time
  // and skips from the in-app event/feedback streams.
  const events = opts.events ?? [];
  const outcomes = analyzeOpenDwell({ feedback, chronicleDir: opts.chronicleDir, now });
  const sustained = outcomes.filter(o => o.tier === "sustained");
  const brief = outcomes.filter(o => o.tier === "brief");
  const hollow = outcomes.filter(o => o.tier === "none");
  const unknownCoverage = outcomes.filter(o => o.tier === "unknown");
  const outcomeTitles = (xs: OpenOutcome[], limit: number) => uniqueRecent(xs, o => o.title, limit);

  const cutoff14 = now.getTime() - 14 * 86400_000;
  const skippedIds = new Set(feedback.filter(f => f.action === "skipped").map(f => f.cardId));
  const viewMs = viewMsByCard(events, cutoff14);
  const browsedPassed = cards.filter(c =>
    (viewMs.get(c.id) ?? 0) >= VIEWED_PASS_MS &&
    !openedIds.has(c.id) && !dislikedIds.has(c.id) && !skippedIds.has(c.id),
  );
  const skippedRecent = cards.filter(c =>
    skippedIds.has(c.id) && now.getTime() - new Date(c.createdAt).getTime() <= 14 * 86400_000,
  );
  const passedScenes = topEntries(countBy([...browsedPassed, ...skippedRecent], c => c.sceneName), 3);

  // Dislike reason routing (roadmap 1.4): the four codes carry different
  // meanings, so the profile must not flatten them into one negative.
  const dislikedRecentFb = feedback.filter(f =>
    f.action === "disliked" && now.getTime() - new Date(f.at).getTime() <= 14 * 86400_000,
  );
  const reasonCount = (code: Feedback["reasonCode"]) => dislikedRecentFb.filter(f => f.reasonCode === code).length;
  const dupN = reasonCount("duplicate");
  const irrN = reasonCount("irrelevant");
  const btN = reasonCount("bad-timing");
  const tgN = reasonCount("too-generic");
  const unspecN = dislikedRecentFb.length - dupN - irrN - btN - tgN;
  const irrelevantTitles = uniqueRecent(
    dislikedRecentFb.filter(f => f.reasonCode === "irrelevant"), f => f.cardSnapshot.title, 4,
  );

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
    "- An open followed by sustained dwell (the page keeps appearing in Chronicle) is a strong positive; an open with no on-screen trace afterwards is a mild negative for that style — likely clickbait or wrong depth.",
    "- Skips and browsed-but-passed cards are soft negatives, weaker than dislike; two or more on one topic ≈ one dislike.",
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
    `- Dislike reasons (14d): duplicate ${dupN}, irrelevant ${irrN}, bad-timing ${btN}, too-generic ${tgN}, unspecified ${unspecN}.`,
    ...(irrelevantTitles.length ? [formatList(irrelevantTitles.map(t => `irrelevant: ${t}`), "")] : []),
    ...(btN ? ["- Bad-timing dislikes are timing complaints, not content negatives — do not downweight those topics."] : []),
    ...(tgN ? ["- Too-generic dislikes: raise the specificity bar — only concrete, immediately usable resources."] : []),
    ...(dupN ? ["- Duplicate dislikes: dedup harder; never re-push the same resource reworded."] : []),
    "",
    "## Open Outcomes (post-open dwell via Chronicle)",
    `- Effective opens (page kept appearing in later summaries): ${sustained.length}; brief: ${brief.length}.`,
    formatList(outcomeTitles(sustained, 4), "No sustained-dwell opens yet."),
    `- Hollow opens (no on-screen trace after click): ${hollow.length}.`,
    ...(hollow.length ? [formatList(outcomeTitles(hollow, 3), "")] : []),
    ...(unknownCoverage.length ? [`- ${unknownCoverage.length} open(s) had no Chronicle coverage within ${Math.round(DWELL_WINDOW_MS / 60_000)}min — not counted as negative.`] : []),
    "",
    "## In-App Attention",
    `- Browsed but passed (read content ≥${Math.round(VIEWED_PASS_MS / 1000)}s, never opened): ${browsedPassed.length}.`,
    formatList(uniqueRecent(browsedPassed, c => c.title, 4), "None yet."),
    `- Skipped cards (explicit pass): ${skippedIds.size}; scenes passed most: ${passedScenes.join(", ") || "none"}.`,
    "",
    "## 追问互动 (Chat Follow-ups)",
    `- Cards followed up on: ${followedUpCards.length}/${cards.length}; recent scenes most followed up: ${followedUpScenes.join(", ") || "none"}.`,
    ...(followedUpTopics.length ? [formatList(followedUpTopics, "No follow-up topics yet.")] : []),
    ...(questionStyle.length ? [`- Question style signals: ${questionStyle.join(", ")} — user tends to ask ${questionStyle.join(" / ")} questions.`] : []),
    ...(followedUpCards.length > 0 ? ["- A follow-up question is a stronger positive signal than a bare open: the card was not just clicked but judged worth digging into."] : []),
    "",
    "## Next Recommendation Bias",
    "- If recent balance is eval-heavy, first try news/product/open-source before another paper or benchmark.",
    "- Topics behind effective opens are higher interest for the next few rounds; do not repeat the exact pages already opened.",
    "- Topics and scenes with chat follow-ups should be weighted higher than mere opens — the user signaled deeper interest.",
    "- Scenes that keep getting skipped or browsed-but-passed should fire less until a goal or summary asks for them again.",
  ];

  const text = lines.join("\n").trim() + "\n";
  return truncateOnLineBoundary(text, PROFILE_MAX_CHARS);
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

  refresh(opts: {
    cards: Card[]; feedback: Feedback[]; events?: CardViewEvent[];
    chatTurns?: ChatTurn[]; chronicleDir: string; now?: Date;
  }): string {
    const next = buildPreferenceProfile(opts);
    if (next !== this.read()) atomicWriteFileSync(this.file, next);
    return next;
  }
}
