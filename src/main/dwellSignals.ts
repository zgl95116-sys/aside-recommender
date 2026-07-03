// Post-open dwell inference. Cards open in the external browser via
// shell.openExternal, so the app never sees the page itself — the only
// post-open sensor is the Chronicle summary stream (~10 min cadence). We join
// each `opened` feedback event against the summaries written shortly after the
// click and tier the open by how many of them still show the opened page.
// Resolution is summary-granularity (minutes), deliberately not seconds.

import fs from "node:fs";
import type { Feedback } from "@shared/types";
import { listSummaryFiles, summaryTimestampMs } from "./chronicleWatcher";
import { bigramContainment } from "./titleSimilarity";
import { DWELL_COVERAGE_GAP_MS, DWELL_LOOKBACK_DAYS, DWELL_MAX_OPENS, DWELL_TITLE_CONTAINMENT, DWELL_WINDOW_MS } from "./config";

/** Matches text describing Aside's own UI inside a Chronicle summary. */
export const ASIDE_UI_RE = /Aside|recommendation|推荐信息|推荐页面|Open Aside|ALSO WAITING|localhost/i;

/**
 * Hosts shared by half the internet — the bare hostname appearing in a summary
 * proves nothing, so these also need the URL's first path segment to appear.
 */
const COMMON_HOSTS = new Set([
  "github.com", "gist.github.com", "x.com", "twitter.com", "arxiv.org",
  "youtube.com", "reddit.com", "medium.com", "news.ycombinator.com",
  "huggingface.co", "google.com", "zhihu.com",
]);

export type OpenDwellTier = "sustained" | "brief" | "none" | "unknown";

export type OpenOutcome = {
  cardId: string;
  title: string;
  sceneId: string;
  openedAt: string;
  tier: OpenDwellTier;
  hits: number;
};

function urlNeedles(rawUrl: string): { host: string | null; pathSeg: string | null } {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    const seg = u.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? null;
    return { host: host.length >= 4 ? host : null, pathSeg: seg && seg.length >= 3 ? seg : null };
  } catch {
    return { host: null, pathSeg: null };
  }
}

function isDwellEvidence(text: string, title: string, host: string | null, pathSeg: string | null): boolean {
  const lower = text.toLowerCase();
  if (host && lower.includes(host)) {
    const needsPath = COMMON_HOSTS.has(host);
    if (!needsPath || (pathSeg != null && lower.includes(pathSeg))) return true;
  }
  // A title can show up because Chronicle photographed Aside's own preview or
  // panel. When the summary mentions the Aside UI, title evidence alone does
  // not prove the user visited the page — only the domain does.
  return bigramContainment(title, text) >= DWELL_TITLE_CONTAINMENT && !ASIDE_UI_RE.test(text);
}

/**
 * Tier each recent `opened` feedback event by Chronicle evidence in the
 * (openAt, openAt + DWELL_WINDOW_MS] window. `unknown` (no coverage) must
 * never be treated as a negative — Chronicle simply was not running.
 */
export function analyzeOpenDwell(opts: {
  feedback: Feedback[];
  chronicleDir: string;
  now?: Date;
  /** Override the DWELL_LOOKBACK_DAYS default (metrics needs both weeks). */
  lookbackDays?: number;
  /** Override the DWELL_MAX_OPENS cap. */
  maxOpens?: number;
}): OpenOutcome[] {
  const now = opts.now ?? new Date();
  const cutoff = now.getTime() - (opts.lookbackDays ?? DWELL_LOOKBACK_DAYS) * 86_400_000;
  const opens = opts.feedback
    .filter(f => f.action === "opened" && new Date(f.at).getTime() >= cutoff)
    .slice(-(opts.maxOpens ?? DWELL_MAX_OPENS));
  if (!opens.length) return [];

  const summaries: { file: string; ts: number }[] = [];
  for (const file of listSummaryFiles(opts.chronicleDir)) {
    let ts = summaryTimestampMs(file);
    if (ts == null) {
      try { ts = fs.statSync(file).mtimeMs; } catch { continue; }
    }
    summaries.push({ file, ts });
  }

  const textCache = new Map<string, string>();
  const readSummary = (file: string): string => {
    const cached = textCache.get(file);
    if (cached != null) return cached;
    let text = "";
    try { text = fs.readFileSync(file, "utf8"); } catch { /* deleted mid-scan */ }
    textCache.set(file, text);
    return text;
  };

  return opens.map(f => {
    const openMs = new Date(f.at).getTime();
    const windowFiles = summaries.filter(s => s.ts > openMs && s.ts <= openMs + DWELL_WINDOW_MS);
    const base = { cardId: f.cardId, title: f.cardSnapshot.title, sceneId: f.sceneId, openedAt: f.at };
    if (!windowFiles.length) return { ...base, tier: "unknown" as const, hits: 0 };
    const { host, pathSeg } = urlNeedles(f.cardSnapshot.url);
    let hits = 0;
    for (const s of windowFiles) {
      if (isDwellEvidence(readSummary(s.file), f.cardSnapshot.title, host, pathSeg)) hits++;
    }
    if (hits >= 2) return { ...base, tier: "sustained", hits };
    if (hits === 1) return { ...base, tier: "brief", hits };
    // No on-screen evidence. Separate a true hollow open (Chronicle was covering
    // the read window, the page just never appeared) from a coverage gap
    // (Chronicle only began writing well after the click). If the first post-open
    // summary is more than DWELL_COVERAGE_GAP_MS late, Chronicle wasn't watching
    // when the user would have been reading — absence isn't evidence of a bounce.
    const firstTs = Math.min(...windowFiles.map(s => s.ts));
    const tier: OpenDwellTier = firstTs - openMs <= DWELL_COVERAGE_GAP_MS ? "none" : "unknown";
    return { ...base, tier, hits };
  });
}
