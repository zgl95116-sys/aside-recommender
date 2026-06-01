import { describe, it, expect } from "vitest";
import { parseAgentOutput, validateAgentResponse } from "./recommender";

describe("parseAgentOutput", () => {
  it("unwraps { result: '...' } envelope", () => {
    const wrapped = JSON.stringify({
      type: "result", result: JSON.stringify({
        should_recommend: true, reasoning: "ok",
        card: { title: "T", summary: "S", url: "https://x.com", why_relevant: "w", tags: ["a"], source_type: "paper" },
      }),
    });
    const parsed = parseAgentOutput(wrapped);
    expect(parsed.should_recommend).toBe(true);
    expect(parsed.card?.title).toBe("T");
  });

  it("strips ```json fence", () => {
    const inner = "```json\n" + JSON.stringify({ should_recommend: false, reasoning: "n", card: null }) + "\n```";
    const wrapped = JSON.stringify({ type: "result", result: inner });
    const parsed = parseAgentOutput(wrapped);
    expect(parsed.should_recommend).toBe(false);
  });

  it("extracts JSON from Codex prose if the final answer includes a prefix", () => {
    const parsed = parseAgentOutput(`codex\n${JSON.stringify({ should_recommend: false, reasoning: "n", card: null })}`);
    expect(parsed.reasoning).toBe("n");
  });
});

describe("validateAgentResponse", () => {
  it("accepts a well-formed positive card", () => {
    expect(validateAgentResponse({
      should_recommend: true, reasoning: "ok",
      card: { title: "T", summary: "S", url: "https://x.com", why_relevant: "w", tags: ["a"], source_type: "paper" },
    }).ok).toBe(true);
  });
  it("accepts a local file URL for current-task cards", () => {
    expect(validateAgentResponse({
      should_recommend: true, reasoning: "ok",
      card: {
        title: "T",
        summary: "S",
        url: "file:///tmp/aside-demo-checklist.md",
        why_relevant: "w",
        tags: ["a"],
        source_type: "other",
      },
    }).ok).toBe(true);
  });
  it("rejects negative with non-null card", () => {
    expect(validateAgentResponse({
      should_recommend: false, reasoning: "n",
      card: { title: "T", summary: "S", url: "https://x.com", why_relevant: "w", tags: ["a"], source_type: "paper" },
    } as any).ok).toBe(false);
  });
  it("rejects positive without a supported URL", () => {
    expect(validateAgentResponse({
      should_recommend: true, reasoning: "ok",
      card: { title: "T", summary: "S", url: "ftp://x", why_relevant: "w", tags: ["a"], source_type: "paper" },
    } as any).ok).toBe(false);
  });
  it("rejects unknown source_type", () => {
    expect(validateAgentResponse({
      should_recommend: true, reasoning: "ok",
      card: { title: "T", summary: "S", url: "https://x.com", why_relevant: "w", tags: ["a"], source_type: "video" },
    } as any).ok).toBe(false);
  });
});
