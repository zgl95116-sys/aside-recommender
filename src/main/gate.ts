// Phase 3 gate: decide whether to interrupt at all, BEFORE spending an agent
// call on what to recommend. Cheap, local, pure — most ticks should Wait.
// (Act/Wait now; an "Ask" tier — a silent low-intrusion nudge — can come later.)
// Mirrors ProAgentBench's When→How split: gate first, score only if Act.

import type { NowState } from "./nowContext";

export const GATE_COOLDOWN_MIN = 15;

export type GateInput = {
  now: NowState;
  minutesSinceLastCard: number | null;          // null = nothing shown yet
  lastOutcome?: "opened" | "disliked" | "skipped" | null;
  cooldownMin?: number;
};

export type GateDecision = { act: boolean; reason: string };

export function gate(input: GateInput): GateDecision {
  if (input.now.meeting) return { act: false, reason: "meeting/presentation — stay silent" };

  const base = input.cooldownMin ?? GATE_COOLDOWN_MIN;
  // A recent dislike means back off harder before trying again.
  const effective = input.lastOutcome === "disliked" ? base * 2 : base;
  const since = input.minutesSinceLastCard;
  if (since != null && since < effective) {
    return { act: false, reason: `cooldown (${Math.round(effective)}min since last card)` };
  }
  return { act: true, reason: "ok" };
}
