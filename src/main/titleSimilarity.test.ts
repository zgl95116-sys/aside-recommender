import { describe, it, expect } from "vitest";
import { titlesSimilar, isSimilarToAny } from "./titleSimilarity";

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
