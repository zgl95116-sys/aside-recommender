import fs from "node:fs";
import path from "node:path";
import type { Card } from "@shared/types";
import { readJsonlFile } from "./jsonl";

const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|msclkid$|igshid$|mc_cid$|mc_eid$|ref$|ref_src$|source$|feature$|share$)/i;
const HOUR_MS = 3600_000;

function stripArxivVersion(id: string): string {
  return id.replace(/\.pdf$/i, "").replace(/v\d+$/i, "");
}

function stableQuery(searchParams: URLSearchParams): string {
  const entries = [...searchParams.entries()]
    .filter(([key]) => !TRACKING_PARAMS.test(key))
    .sort(([ak, av], [bk, bv]) => ak === bk ? av.localeCompare(bv) : ak.localeCompare(bk));
  return new URLSearchParams(entries).toString();
}

export function canonicalResourceKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = u.pathname.replace(/\/+$/, "") || "/";

    if (host === "arxiv.org") {
      const match = pathname.match(/^\/(?:abs|pdf|html)\/([^/]+)$/i);
      if (match) return `arxiv:${stripArxivVersion(match[1]).toLowerCase()}`;
    }

    if (host === "github.com") {
      const [owner, repo] = pathname.split("/").filter(Boolean);
      if (owner && repo) return `github:${owner.toLowerCase()}/${repo.toLowerCase().replace(/\.git$/i, "")}`;
    }

    if (host === "openreview.net") {
      const id = u.searchParams.get("id");
      if (id) return `openreview:${id}`;
    }

    if (host === "doi.org") {
      return `doi:${decodeURIComponent(pathname.slice(1)).toLowerCase()}`;
    }

    const query = stableQuery(u.searchParams);
    return `${u.protocol}//${host}${pathname}${query ? `?${query}` : ""}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

/**
 * Unified display lifetime: any card older than this drops off the rail,
 * regardless of type. (Was source-aware, 12h..14d, but that left stale cards
 * lingering — users want a single "clear after 48h" rule.) Expiry only hides
 * from the UI; cards.jsonl keeps everything as feedback signal.
 */
export const CARD_EXPIRE_HOURS = 48;

export function isActiveCard(card: Card, now = new Date()): boolean {
  const createdAt = Date.parse(card.createdAt);
  if (!Number.isFinite(createdAt)) return true;
  return now.getTime() - createdAt <= CARD_EXPIRE_HOURS * HOUR_MS;
}

export class CardStore {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, "");
  }
  add(c: Card) {
    fs.appendFileSync(this.file, JSON.stringify(c) + "\n");
  }
  all(): Card[] {
    return readJsonlFile<Card>(this.file);
  }
  history(limit: number): Card[] {
    const all = this.all();
    return all.slice(-limit).reverse();
  }
  activeHistory(limit: number, now = new Date()): Card[] {
    const active = this.all().filter(c => isActiveCard(c, now));
    return active.slice(-limit).reverse();
  }
  hasRecentUrl(url: string, hours: number): boolean {
    const cutoff = Date.now() - hours * 3600_000;
    return this.all().some(c => c.url === url && new Date(c.createdAt).getTime() >= cutoff);
  }
  hasResource(url: string): boolean {
    const key = canonicalResourceKey(url);
    return this.all().some(c => canonicalResourceKey(c.url) === key);
  }
  recentTitles(limit: number): string[] {
    return this.history(limit).map(c => c.title);
  }
  recentUrls(limit: number): string[] {
    return this.history(limit).map(c => c.url);
  }
}
