// Centralized tunables for the main process. Edit this file to change
// timeouts, throttling thresholds, or context-size limits — no need to grep.
// Renderer-side numbers (e.g. STASH_DELAY_MS) live alongside their owner
// since they don't cross the IPC boundary.

// ─── Agent command ──────────────────────────────────────────────────────────

/** Per-call timeout for card recommendation agent runs. */
export const CODEX_DEFAULT_TIMEOUT_MS = 240_000;

/** Per-call timeout for meta-selector agent runs (shorter — meta is cheap). */
export const META_TIMEOUT_MS = 180_000;

/** Per-call timeout for idle preference distillation. */
export const DISTILL_TIMEOUT_MS = 180_000;

/** How long to wait before retrying a transient parse/exit failure. */
export const CODEX_RETRY_WAIT_MS = 5_000;

/** Per-turn timeout for card-chat codex calls. Resumed turns are much faster
 *  than recommendation runs (context is already in the session). */
export const CHAT_TIMEOUT_MS = 120_000;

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

// ─── Implicit feedback signals (dwellSignals / preferenceProfile) ───────────

/** Post-open window in which Chronicle summaries count as dwell evidence. */
export const DWELL_WINDOW_MS = 35 * 60_000;

/**
 * If the FIRST post-open summary lands more than this long after the click,
 * Chronicle was not covering the moment the user would have been reading — so a
 * no-evidence result is `unknown`, not a hollow `none`. Chronicle writes on a
 * ~10min cadence; this allows one skipped beat before we stop trusting absence.
 */
export const DWELL_COVERAGE_GAP_MS = 15 * 60_000;

/** Only opens from the last N days are dwell-analyzed. */
export const DWELL_LOOKBACK_DAYS = 14;

/** Cap dwell analysis to the most recent N opens (profile stays cheap). */
export const DWELL_MAX_OPENS = 40;

/** Bigram containment of card title in summary text to count as a title hit. */
export const DWELL_TITLE_CONTAINMENT = 0.6;

/** Content viewed at least this long without opening → "browsed but passed". */
export const VIEWED_PASS_MS = 8_000;

/** A bad-timing dislike silences its scene for this long (timing-only signal). */
export const BAD_TIMING_COOLDOWN_MIN = 90;

/** Duplicate-reason dislikes stay hard-blacklisted this long (vs 7d default). */
export const DUPLICATE_BLACKLIST_DAYS = 30;

// ─── Card chat context (chatContext / chatService) ──────────────────────────

/** Cap for the trigger summary embedded in the first chat turn. */
export const CHAT_TRIGGER_SUMMARY_CHARS = 6_000;

/** Cap per recent summary embedded in the first chat turn. */
export const CHAT_RECENT_SUMMARY_CHARS = 3_000;

/** How many recent summaries (excl. trigger) ride along on the first turn. */
export const CHAT_RECENT_SUMMARY_COUNT = 2;

/** Cap for the [上下文更新] freshness block prepended to resumed turns. */
export const CHAT_FRESHNESS_CHARS = 600;

/** Max prior turns replayed when rebuilding a lost codex session. */
export const CHAT_REBUILD_MAX_TURNS = 12;

/** Cap per replayed turn in a rebuilt session prompt. */
export const CHAT_REBUILD_TURN_CHARS = 1_500;
