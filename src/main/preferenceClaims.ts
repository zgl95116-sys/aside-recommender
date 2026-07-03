// PROFILE layer: durable preference claims with bi-temporal validity (Zep-style).
// A contradiction invalidates the old claim rather than overwriting it, so the
// profile keeps its history and can answer point-in-time ("what did we believe
// then?") queries. Pure + time-injected, so fully unit-testable.

export type PreferenceClaim = {
  id: string;
  statement: string;               // "wants hands-on engineering, not surveys"
  polarity: "like" | "dislike";
  importance: number;              // 1..10, assigned at distillation time
  support: string[];               // source event ids, for explainability
  validFromMs: number;
  invalidAtMs?: number;            // set when superseded; the row is never deleted
  source: "user" | "inferred";
  topics?: string[];               // topics this claim governs; dislike claims drive card veto
};

/** Claims live at `nowMs`: already valid, not yet invalidated. */
export function activeClaims(claims: PreferenceClaim[], nowMs: number): PreferenceClaim[] {
  return claims.filter(c => c.validFromMs <= nowMs && (c.invalidAtMs == null || c.invalidAtMs > nowMs));
}

/** Stamp a claim invalid as of nowMs (no-op if already invalid). Immutable. */
export function invalidate(claims: PreferenceClaim[], id: string, nowMs: number): PreferenceClaim[] {
  return claims.map(c => (c.id === id && c.invalidAtMs == null ? { ...c, invalidAtMs: nowMs } : c));
}

/** Replace a claim: invalidate the old, append the new valid from nowMs. */
export function supersede(
  claims: PreferenceClaim[], oldId: string, next: PreferenceClaim, nowMs: number,
): PreferenceClaim[] {
  return [...invalidate(claims, oldId, nowMs), { ...next, validFromMs: nowMs, invalidAtMs: undefined }];
}
