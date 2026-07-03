import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FeedbackStore } from "./feedbackStore";
import type { Feedback } from "@shared/types";

function fb(id: string, action: Feedback["action"]): Feedback {
  return {
    cardId: id, sceneId: "scene-x", at: new Date().toISOString(), action,
    cardSnapshot: { title: `t-${id}`, tags: ["a"], sourceType: "paper", url: `https://e.com/${id}` },
  };
}

describe("FeedbackStore", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-fb-")); });

  it("append + recent reads back in append order, limited", () => {
    const f = path.join(dir, "feedback.jsonl");
    const store = new FeedbackStore(f);
    store.append(fb("1", "opened"));
    store.append(fb("2", "disliked"));
    store.append(fb("3", "opened"));
    const recent = store.recent(2);
    expect(recent.map(r => r.cardId)).toEqual(["2", "3"]);
  });

  it("skips corrupt lines instead of failing the whole read", () => {
    const f = path.join(dir, "feedback.jsonl");
    const store = new FeedbackStore(f);
    store.append(fb("1", "opened"));
    fs.appendFileSync(f, "{corrupt\n");
    store.append(fb("2", "disliked"));
    expect(store.all().map(r => r.cardId)).toEqual(["1", "2"]);
  });

  it("skipped cards never enter the dislike blacklist", () => {
    const f = path.join(dir, "feedback.jsonl");
    const store = new FeedbackStore(f);
    store.append(fb("9", "skipped"));
    const bl = store.dislikeBlacklist(7);
    expect(bl.titles).not.toContain("t-9");
    expect(bl.urls).not.toContain("https://e.com/9");
  });

  it("routes blacklist by reason: bad-timing excluded, duplicate remembered longer", () => {
    const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
    const f = path.join(dir, "feedback.jsonl");
    const store = new FeedbackStore(f);
    const mk = (id: string, reasonCode: Feedback["reasonCode"], at: string): Feedback => ({
      cardId: id, sceneId: "s", at, action: "disliked", reasonCode,
      cardSnapshot: { title: `t-${id}`, tags: [], sourceType: "paper", url: `https://e.com/${id}` },
    });
    store.append(mk("bt", "bad-timing", daysAgo(1)));
    store.append(mk("dup", "duplicate", daysAgo(20)));
    store.append(mk("irr", "irrelevant", daysAgo(20)));
    store.append(mk("legacy", undefined, daysAgo(1)));
    const bl = store.dislikeBlacklist(7);
    expect(bl.titles).not.toContain("t-bt");   // bad-timing never blocks content
    expect(bl.titles).toContain("t-dup");      // duplicate: 30d window
    expect(bl.titles).not.toContain("t-irr");  // irrelevant beyond 7d expires
    expect(bl.titles).toContain("t-legacy");   // legacy rows keep 7d behavior
  });

  it("disliked URLs and exact titles are hard-blocked, but broad tags are not", () => {
    const f = path.join(dir, "feedback.jsonl");
    const store = new FeedbackStore(f);
    const x = fb("1", "disliked");
    x.cardSnapshot.tags = ["OpenAI", "proactive-agent"];
    store.append(x);
    const bl = store.dislikeBlacklist(7);
    expect(bl.tags).toEqual([]);
    expect(bl.titles).toContain("t-1");
    expect(bl.urls).toContain("https://e.com/1");
  });

  it("updateReasonCode sets code + source on the matching dislike and persists", () => {
    const f = path.join(dir, "feedback.jsonl");
    const store = new FeedbackStore(f);
    const d = fb("7", "disliked"); d.reason = "太泛了";
    store.append(fb("1", "opened"));
    store.append(d);
    expect(store.updateReasonCode("7", d.at, "too-generic", "inferred")).toBe(true);
    const reloaded = new FeedbackStore(f).all().find(x => x.cardId === "7");
    expect(reloaded?.reasonCode).toBe("too-generic");
    expect(reloaded?.reasonSource).toBe("inferred");
  });

  it("updateReasonCode returns false when nothing matches", () => {
    const f = path.join(dir, "feedback.jsonl");
    const store = new FeedbackStore(f);
    store.append(fb("1", "disliked"));
    expect(store.updateReasonCode("nope", "2020-01-01T00:00:00Z", "duplicate", "inferred")).toBe(false);
  });

  it("updateReasonCode leaves other entries untouched", () => {
    const f = path.join(dir, "feedback.jsonl");
    const store = new FeedbackStore(f);
    const a = fb("a", "opened");
    const d = fb("d", "disliked");
    store.append(a); store.append(d);
    store.updateReasonCode("d", d.at, "irrelevant", "inferred");
    const all = new FeedbackStore(f).all();
    expect(all.length).toBe(2);
    expect(all.find(x => x.cardId === "a")?.reasonCode).toBeUndefined();
    expect(all.find(x => x.cardId === "a")?.action).toBe("opened");
  });
});
