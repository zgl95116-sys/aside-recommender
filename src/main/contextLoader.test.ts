import { describe, it, expect, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadContext, buildPrompt, trimProfile } from "./contextLoader";
import type { Scene, Feedback } from "@shared/types";

describe("contextLoader.loadContext", () => {
  let chronDir: string; let memoryFile: string; let goalsFile: string;
  beforeEach(() => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-ctx-"));
    chronDir = path.join(root, "chron"); fs.mkdirSync(chronDir);
    for (let i = 0; i < 8; i++) {
      const t = `2026-05-14T0${i}-00-00-xx-10min-memory-summary.md`;
      fs.writeFileSync(path.join(chronDir, t), `body ${i}`);
    }
    memoryFile = path.join(root, "memory_summary.md"); fs.writeFileSync(memoryFile, "PROFILE");
    goalsFile = path.join(root, "goals.md"); fs.writeFileSync(goalsFile, "GOALS");
  });

  it("picks last 6 summaries with newest as trigger", () => {
    const scene: Scene = { id: "s", name: "n", prompt: "p", enabled: true, throttleMinutes: 15, dailyCap: 24 };
    const ctx = loadContext({
      chronicleDir: chronDir,
      memorySummaryFile: memoryFile,
      goalsFile,
      scene,
      recentFeedback: [],
      recentCardTitles: [],
      recentCardUrls: [],
      triggerFile: path.join(chronDir, "2026-05-14T07-00-00-xx-10min-memory-summary.md"),
    });
    expect(ctx.longTermProfile).toBe("PROFILE");
    expect(ctx.explicitGoals).toBe("GOALS");
    expect(ctx.triggerSummary.content).toBe("body 7");
    expect(ctx.recentSummaries).toHaveLength(6);
    expect(ctx.recentSummaries[0].content).toBe("body 1");
    expect(ctx.recentSummaries[5].content).toBe("body 6");
    expect(ctx.pendingSummaries).toHaveLength(7);
  });

  it("keeps summaries since the last delivered card as pending context", () => {
    const scene: Scene = { id: "s", name: "n", prompt: "p", enabled: true, throttleMinutes: 15, dailyCap: 24 };
    const ctx = loadContext({
      chronicleDir: chronDir,
      memorySummaryFile: memoryFile,
      goalsFile,
      scene,
      recentFeedback: [],
      recentCardTitles: [],
      recentCardUrls: [],
      triggerFile: path.join(chronDir, "2026-05-14T07-00-00-xx-10min-memory-summary.md"),
      lastCardAt: "2026-05-14T04:30:00.000Z",
    });
    expect(ctx.pendingSummaries.map(s => s.content)).toEqual(["body 5", "body 6"]);
  });
});

describe("contextLoader.buildPrompt", () => {
  it("includes all sections + scene name + feedback samples", () => {
    const fb: Feedback = {
      cardId: "c1", sceneId: "s", at: new Date().toISOString(),
      action: "disliked", reason: "太基础",
      cardSnapshot: { title: "Boring paper", tags: [], sourceType: "paper", url: "u" },
    };
    const prompt = buildPrompt({
      longTermProfile: "PROFILE",
      preferenceProfile: "PREF_PROFILE",
      explicitGoals: "GOALS",
      recentSummaries: [{ file: "a.md", content: "AAA" }],
      pendingSummaries: [{ file: "pending.md", content: "PENDING" }],
      triggerSummary: { file: "b.md", content: "BBB" },
      scene: { id: "s", name: "论文灵感", prompt: "找论文", enabled: true, throttleMinutes: 15, dailyCap: 24 },
      recentFeedback: [fb],
      recentCardTitles: ["already-recommended"],
      recentCardUrls: ["https://already.example/paper"],
    });
    expect(prompt).toContain("PROFILE");
    expect(prompt).toContain("PREF_PROFILE");
    expect(prompt).toContain("GOALS");
    expect(prompt).toContain("AAA");
    expect(prompt).toContain("PENDING");
    expect(prompt).toContain("BBB");
    expect(prompt).toContain("论文灵感");
    expect(prompt).toContain("找论文");
    expect(prompt).toContain("Boring paper");
    expect(prompt).toContain("already-recommended");
    expect(prompt).toContain("https://already.example/paper");
    expect(prompt).toMatch(/should_recommend/);
  });
});

describe("contextLoader.buildPrompt output language", () => {
  afterEach(() => { delete process.env.ASIDE_OUTPUT_LANG; });
  const ctx = {
    longTermProfile: "", preferenceProfile: "", explicitGoals: "",
    recentSummaries: [], pendingSummaries: [],
    triggerSummary: { file: "b.md", content: "BBB" },
    scene: { id: "s", name: "S", prompt: "p", enabled: true, throttleMinutes: 15, dailyCap: 24 },
    recentFeedback: [], recentCardTitles: [], recentCardUrls: [],
  };

  it("defaults to Chinese cards with no override line", () => {
    expect(buildPrompt(ctx)).not.toContain("Output language");
  });

  it("appends an output-language override when ASIDE_OUTPUT_LANG is set", () => {
    process.env.ASIDE_OUTPUT_LANG = "en";
    const p = buildPrompt(ctx);
    expect(p).toContain("Output language: en");
  });

  it("treats zh as the default, adding no override line", () => {
    process.env.ASIDE_OUTPUT_LANG = "zh";
    expect(buildPrompt(ctx)).not.toContain("Output language");
  });
});

describe("contextLoader.trimProfile", () => {
  it("keeps User Profile + User preferences, drops General Tips and What's in Memory", () => {
    const raw = [
      "## User Profile", "p1", "p2", "",
      "## User preferences", "- pref a", "- pref b", "",
      "## General Tips", "- tip 1", "- tip 2", "",
      "## What's in Memory", "- mem 1", "- mem 2",
    ].join("\n");
    const out = trimProfile(raw);
    expect(out).toContain("User Profile");
    expect(out).toContain("User preferences");
    expect(out).toContain("pref a");
    expect(out).not.toContain("General Tips");
    expect(out).not.toContain("tip 1");
    expect(out).not.toContain("What's in Memory");
    expect(out).not.toContain("mem 1");
  });
  it("returns full text when neither dropped section is present", () => {
    const raw = "## User Profile\nfoo\n## User preferences\nbar\n";
    expect(trimProfile(raw).trim()).toBe("## User Profile\nfoo\n## User preferences\nbar");
  });
  it("returns empty for empty input", () => {
    expect(trimProfile("")).toBe("");
  });
});
