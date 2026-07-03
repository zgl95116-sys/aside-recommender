import { describe, it, expect } from "vitest";
import { extractNow } from "./nowContext";

describe("extractNow", () => {
  it("picks known topics that appear in the recent summary text", () => {
    const r = extractNow("用户在 VS Code 里调试 rust 的 async 代码", ["rust", "async", "cooking"]);
    expect([...r.topics].sort()).toEqual(["async", "rust"]);
  });

  it("is low-confidence when nothing matches", () => {
    const r = extractNow("用户在发呆", ["rust"]);
    expect(r.topics).toEqual([]);
    expect(r.confidence).toBeLessThan(0.3);
  });

  it("gains confidence with more distinct matched topics", () => {
    const one = extractNow("rust", ["rust", "async", "gui"]);
    const three = extractNow("rust async gui", ["rust", "async", "gui"]);
    expect(three.confidence).toBeGreaterThan(one.confidence);
  });

  it("flags meetings / presentations", () => {
    expect(extractNow("正在开会讨论排期", []).meeting).toBe(true);
    expect(extractNow("屏幕分享演示 demo", []).meeting).toBe(true);
    expect(extractNow("在安静地写代码", []).meeting).toBe(false);
  });

  it("matches case-insensitively and dedups topics", () => {
    expect(extractNow("OpenAI 又发布了，OpenAI 真快", ["openai"]).topics).toEqual(["openai"]);
  });
});
