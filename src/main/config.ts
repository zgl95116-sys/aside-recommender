// Centralized tunables for the main process. Edit this file to change
// timeouts, throttling thresholds, or context-size limits — no need to grep.
// Renderer-side numbers (e.g. STASH_DELAY_MS) live alongside their owner
// since they don't cross the IPC boundary.

// ─── Agent command ──────────────────────────────────────────────────────────

/** Per-call timeout for card recommendation agent runs. */
export const CODEX_DEFAULT_TIMEOUT_MS = 120_000;

/** Per-call timeout for meta-selector agent runs (shorter — meta is cheap). */
export const META_TIMEOUT_MS = 45_000;

/** How long to wait before retrying a transient parse/exit failure. */
export const CODEX_RETRY_WAIT_MS = 5_000;

// ─── Context assembly (contextLoader) ───────────────────────────────────────

/** Cap per chronicle summary file, in chars, when assembling the prompt. */
export const MAX_PER_SUMMARY_CHARS = 6_000;

/** Cap the long-term profile (memory_summary.md) at this many chars. */
export const MAX_PROFILE_CHARS = 20_000;

/** Tighter cap for pending (un-served) summaries since they're cumulative. */
export const PENDING_SUMMARY_CHUNK_CHARS = 3_500;

// ─── Meta-selector behavior (metaSelector) ──────────────────────────────────

/** Default ceiling on how many scenes the meta-selector may fire per round. */
export const META_DEFAULT_MAX_FIRE = 2;

/**
 * Current-task cards reuse a handful of workspace entry URLs (localhost, Feishu
 * docs/messenger). Allow reuse of the same URL only after this many hours have
 * passed, so the same entry point can't be pushed back-to-back all day.
 */
export const CURRENT_TASK_URL_COOLDOWN_HOURS = 12;

/** Silence ≥ this many minutes → meta pressure HIGH (should usually push). */
export const SILENCE_HIGH_MIN = 45;

/** Silence ≥ this many minutes → meta pressure NORMAL (lean toward push). */
export const SILENCE_NORMAL_MIN = 20;

// ─── Window / stash (index.ts) ──────────────────────────────────────────────

/** Width in px of the right-edge trigger strip that re-summons a stashed window. */
export const STASH_TRIGGER_W = 8;

/** Default duration of the stash/unstash tween in ms. */
export const STASH_TWEEN_MS = 280;

/** How long to flash the window frame when a new card arrives. */
export const NEW_CARD_FLASH_MS = 1_500;
