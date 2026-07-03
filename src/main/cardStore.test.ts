import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CardStore, canonicalResourceKey } from "./cardStore";
import type { Card, SourceType } from "@shared/types";

function card(id: string, url: string, when = new Date(), sourceType: SourceType = "paper", sceneId = "s", sceneName = "S"): Card {
  return {
    id, sceneId, sceneName, createdAt: when.toISOString(),
    title: `t-${id}`, summary: "", url, whyRelevant: "", tags: [],
    sourceType, triggerSummaryFile: "f.md",
  };
}

describe("CardStore", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-cards-")); });

  it("add appends to jsonl and returns history newest-first", () => {
    const store = new CardStore(path.join(dir, "cards.jsonl"));
    store.add(card("1", "https://a.com"));
    store.add(card("2", "https://b.com"));
    expect(store.history(10).map(c => c.id)).toEqual(["2", "1"]);
  });

  it("skips corrupt lines instead of failing the whole read", () => {
    const file = path.join(dir, "cards.jsonl");
    const store = new CardStore(file);
    store.add(card("1", "https://a.com"));
    fs.appendFileSync(file, "{corrupt\n");
    store.add(card("2", "https://b.com"));
    expect(store.all().map(c => c.id)).toEqual(["1", "2"]);
  });

  it("hasRecentUrl detects URL within window", () => {
    const store = new CardStore(path.join(dir, "cards.jsonl"));
    store.add(card("old", "https://a.com", new Date(Date.now() - 72 * 3600_000)));
    store.add(card("new", "https://b.com", new Date()));
    expect(store.hasRecentUrl("https://a.com", 48)).toBe(false);
    expect(store.hasRecentUrl("https://b.com", 48)).toBe(true);
  });

  it("returns recent URLs newest-first", () => {
    const store = new CardStore(path.join(dir, "cards.jsonl"));
    store.add(card("1", "https://a.com"));
    store.add(card("2", "https://b.com"));
    expect(store.recentUrls(2)).toEqual(["https://b.com", "https://a.com"]);
  });

  it("returns active history using a unified 48h TTL, type-agnostic, without deleting", () => {
    const store = new CardStore(path.join(dir, "cards.jsonl"));
    const now = new Date("2026-06-01T12:00:00Z");
    const h = 3600_000;
    store.add(card("task-30h", "https://task.example", new Date(now.getTime() - 30 * h), "other", "scene-current-task", "当前任务助攻"));
    store.add(card("news-10h", "https://news.example", new Date(now.getTime() - 10 * h), "news"));
    store.add(card("github-10d", "https://github.com/acme/project", new Date(now.getTime() - 10 * 24 * h), "github"));
    store.add(card("paper-3d", "https://arxiv.org/abs/2605.00001", new Date(now.getTime() - 3 * 24 * h), "paper"));

    // 48h cutoff regardless of type: 30h + 10h stay; 10d + 3d (even github/paper) expire
    expect(store.activeHistory(10, now).map(c => c.id).sort()).toEqual(["news-10h", "task-30h"]);
    // full history keeps everything — expiry hides, never deletes
    expect(store.history(10).length).toBe(4);
  });

  it("canonicalizes common resource URLs", () => {
    expect(canonicalResourceKey("https://arxiv.org/pdf/2603.15039v2.pdf?utm_source=x")).toBe("arxiv:2603.15039");
    expect(canonicalResourceKey("https://www.github.com/Browser-Use/Browser-Use/tree/main?ref=hn")).toBe("github:browser-use/browser-use");
    expect(canonicalResourceKey("https://openreview.net/forum?id=abc123&utm_campaign=x")).toBe("openreview:abc123");
  });

  it("hasResource detects the same pushed resource beyond the short URL window", () => {
    const store = new CardStore(path.join(dir, "cards.jsonl"));
    store.add(card("old", "https://arxiv.org/abs/2603.15039", new Date(Date.now() - 90 * 24 * 3600_000)));
    expect(store.hasRecentUrl("https://arxiv.org/pdf/2603.15039v2.pdf", 48)).toBe(false);
    expect(store.hasResource("https://arxiv.org/pdf/2603.15039v2.pdf")).toBe(true);
  });
});
