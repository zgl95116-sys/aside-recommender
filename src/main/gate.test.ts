import { describe, it, expect } from "vitest";
import { gate, GATE_COOLDOWN_MIN } from "./gate";
import type { NowState } from "./nowContext";

const now = (over: Partial<NowState> = {}): NowState => ({ topics: [], confidence: 0.5, meeting: false, ...over });

describe("gate", () => {
  it("waits during a meeting regardless of timing", () => {
    expect(gate({ now: now({ meeting: true }), minutesSinceLastCard: 120 }).act).toBe(false);
  });

  it("waits within the cooldown window", () => {
    expect(gate({ now: now(), minutesSinceLastCard: 5 }).act).toBe(false);
  });

  it("acts after the cooldown when not in a meeting", () => {
    expect(gate({ now: now(), minutesSinceLastCard: GATE_COOLDOWN_MIN + 1 }).act).toBe(true);
  });

  it("acts when no card has ever been shown", () => {
    expect(gate({ now: now(), minutesSinceLastCard: null }).act).toBe(true);
  });

  it("extends the cooldown after a dislike", () => {
    expect(gate({ now: now(), minutesSinceLastCard: GATE_COOLDOWN_MIN + 1, lastOutcome: "disliked" }).act).toBe(false);
    expect(gate({ now: now(), minutesSinceLastCard: GATE_COOLDOWN_MIN * 2 + 1, lastOutcome: "disliked" }).act).toBe(true);
  });

  it("returns a reason for why it waited", () => {
    expect(gate({ now: now({ meeting: true }), minutesSinceLastCard: 120 }).reason).toContain("meeting");
  });
});
