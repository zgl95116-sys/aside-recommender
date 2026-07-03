// NOW layer: derive "what the user is doing right now" from the most recent
// screen-activity summaries. Heuristic v1 — match a known topic vocabulary
// (built from card tags) against the summary text, flag meetings, and report a
// confidence the fusion step uses to weight current-task signal vs durable taste.
// Deliberately ephemeral: callers recompute this each tick, never persist it.
// (An LLM-based extractor can replace the body later without changing callers.)

export type NowState = { topics: string[]; confidence: number; meeting: boolean };

const MEETING_RE = /屏幕分享|正在演示|演示\s*demo|zoom.+会议|视频会议|正在开会|开会|google\s*meet|腾讯会议|飞书.{0,4}会议/i;

const norm = (t: string) => t.trim().toLowerCase();

export function extractNow(summaryText: string, knownTopics: string[]): NowState {
  const lower = summaryText.toLowerCase();
  const matched = [...new Set(knownTopics.map(norm).filter(Boolean))].filter(t => lower.includes(t));
  const meeting = MEETING_RE.test(summaryText);
  // No signal → low confidence (lean on durable taste); more distinct matches →
  // more confident we know the current task, saturating at 1.
  const confidence = matched.length === 0 ? 0.2 : Math.min(1, 0.4 + 0.2 * matched.length);
  return { topics: matched, confidence, meeting };
}
