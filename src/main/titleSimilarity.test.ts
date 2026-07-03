import { describe, it, expect } from "vitest";
import { titlesSimilar, isSimilarToAny, bigramContainment } from "./titleSimilarity";

describe("titlesSimilar", () => {
  it("treats identical titles as similar", () => {
    expect(titlesSimilar("Aside 本地回归核对卡", "Aside 本地回归核对卡")).toBe(true);
  });

  it("treats real near-duplicate task cards as similar", () => {
    // Both disliked by the user as 'same content' — share 'Aside 本地' stem + '卡'.
    expect(titlesSimilar("Aside 本地回归核对卡", "Aside 本地输出监控补查卡")).toBe(true);
  });

  it("ignores whitespace and punctuation differences", () => {
    expect(titlesSimilar("Release 发布前检查清单", "Release发布前检查清单！")).toBe(true);
  });

  it("treats unrelated titles as not similar", () => {
    expect(titlesSimilar("Aside 本地回归核对卡", "MemGUI-Bench：手机 GUI 记忆评测")).toBe(false);
  });

  it("does not collapse two distinct paper titles", () => {
    expect(titlesSimilar("ProAgent：端到端主动 Agent", "Pare-Bench：用户模拟器评测介入时机")).toBe(false);
  });
});

describe("isSimilarToAny", () => {
  it("returns true when the title matches one of several past titles", () => {
    const past = ["MemGUI-Bench：手机 GUI 记忆评测", "Aside 本地回归核对卡"];
    expect(isSimilarToAny("Aside 本地输出监控补查卡", past)).toBe(true);
  });

  it("returns false when none are similar", () => {
    const past = ["MemGUI-Bench：手机 GUI 记忆评测", "Townscaper 浏览器 demo"];
    expect(isSimilarToAny("Aside 本地输出监控补查卡", past)).toBe(false);
  });

  it("returns false against an empty list", () => {
    expect(isSimilarToAny("anything", [])).toBe(false);
  });
});

describe("bigramContainment", () => {
  it("is 1 when the haystack quotes the title verbatim", () => {
    expect(bigramContainment("OpenAI 发布新模型", "用户正在浏览 OpenAI 发布新模型 的页面")).toBe(1);
  });

  it("is high when most of the title appears, despite paraphrase", () => {
    const v = bigramContainment("Anthropic Fable 5 发布详解", "屏幕上是一篇关于 Anthropic Fable 5 发布的长文，用户滚动阅读");
    expect(v).toBeGreaterThanOrEqual(0.6);
  });

  it("is low for unrelated text", () => {
    expect(bigramContainment("OpenAI 发布新模型", "用户在写周报和排期")).toBeLessThan(0.3);
  });

  it("handles empty inputs", () => {
    expect(bigramContainment("", "anything")).toBe(0);
    expect(bigramContainment("title", "")).toBe(0);
  });
});
