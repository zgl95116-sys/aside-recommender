# Roadmap

Direction, not commitment. Ordering follows one principle: **measure first, timing before content, signals before algorithms.**

## Shipped

- Card lifecycle telemetry: exposure, content-view dwell, open, post-open dwell tiers, skip, dislike.
- One-tap dislike reasons (duplicate / irrelevant / bad timing / too generic), each routed to a different corrective path (blacklists, cooldowns, profile notes).
- Metrics panel: weekly effective-open rate, dislike rate, ignore rate, per-scene performance.
- Replay harness (`npm run replay`): re-run history after a prompt/strategy change and diff old vs new cards before going live.
- Three-layer memory (NOW / LATELY / PROFILE) with LLM-distilled preference claims and idle-time reflection.
- Per-card follow-up chat with session resume.

## Next: Timing Model

Upgrade "fixed throttle" to "moment judgment":

- **Task-boundary detection** — recommend at task gaps (PR closed, doc finished, meeting ended), stay silent mid-focus.
- **Adaptive interruption budget** — consecutive ignored cards back off exponentially; consecutive opens relax the budget.
- **Urgency tiers** — current-task cards fire immediately; evergreen paper/news cards batch into a digest at configurable times.
- **Suppression list** — explicit, tested silence during screen share, meetings, recording, and full-screen presentations.

## Later: Learning Loop Visibility

- Instant "showing fewer like this" acknowledgment after a dislike.
- A readable, editable preference profile in Settings — users can see what the system learned and correct it.
- Topic-level affinity instead of exact URL/title blacklists.

## Later: Cold Start

- Two-minute onboarding: pick interest directions, write one goal line, seed the profile.
- Sample-card calibration (quick 👍/👎 on diverse examples).
- Progressive activation: fewer cards in week one, ramping with earned trust.

## Eventually: Algorithm Upgrades

Gated on stable metrics from the phases above:

- Bandit-based scene selection (Thompson sampling over open/ignore) replacing hand-written biases.
- Embedding-based dedup and topic clustering replacing string similarity.

## Red Lines

- **Privacy**: new signals stay local; any new data entering prompts must be documented in [privacy.md](privacy.md) first.
- **Cost**: distillation, reflection, and digests are extra agent calls — daily call count is capped and surfaced in metrics.
- **Overfitting**: the profile keeps an exploration quota (a couple of off-profile cards per week) to avoid interest bubbles.
