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
});
