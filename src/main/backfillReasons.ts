// Pure helpers for the one-off reason-code backfill. The agent-driven script
// (scripts/backfill-reason-codes.ts) is a thin shell around these so the
// selection + merge rules stay unit-testable.

import type { DislikeReasonCode, Feedback } from "@shared/types";

/**
 * A disliked card that has free text but no structured code yet. We never touch
 * entries that already carry a code (a user pick wins) or have no text to read.
 */
export function needsBackfill(f: Feedback): boolean {
  return f.action === "disliked" && !f.reasonCode && !!f.reason?.trim();
}

/** Attach an inferred code, recording provenance so a later user pick can override. */
export function withInferredCode(f: Feedback, code: DislikeReasonCode): Feedback {
  return { ...f, reasonCode: code, reasonSource: "inferred" };
}
