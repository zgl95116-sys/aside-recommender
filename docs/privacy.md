# Privacy

OpenAside is local-first, not local-only.

The app stores its state locally under `ASIDE_DATA_DIR`, but recommendation generation calls the configured agent command. With the default `codex` command, prompt text can be sent to the model provider used by your Codex CLI account.

## Data Stored Locally

The data directory contains:

- `goals.md`
- `scenes.json`
- `preference-profile.md`
- `cards.jsonl`
- `feedback.jsonl`
- `events.jsonl` (card content-view durations measured inside the OpenAside window)
- `replays/` (replay reports containing card titles and URLs)
- `summary-cursor.json`
- runtime logs and lock files

Generated cards, goals, feedback, and logs may include private work context, URLs, document titles, and summarized screen activity.

## Data Sent To The Agent

Each agent call can include:

- recent screen-memory summaries from `ASIDE_SUMMARY_DIR`
- the optional long-term profile from `ASIDE_MEMORY_SUMMARY_FILE`
- goals from `goals.md`
- recent open/dislike/skip feedback
- recent card titles and URLs
- scene prompts
- aggregated implicit-signal lines inside the preference profile (post-open
  dwell tiers, skipped and browsed-but-passed card titles — titles OpenAside itself
  generated, never raw screen text or per-second timings)

Do not run OpenAside on machines or summary directories that contain information you are not allowed to send to your configured model provider.

## Card chat (follow-up questions)

Asking a follow-up question on a card sends the following to the configured agent provider: the card and its recommendation reasoning, the triggering and recent screen summaries, the three-layer memory block (NOW / LATELY / PROFILE), your long-term profile and goals, and your question.

Unlike recommendation runs, chat sessions are **not** ephemeral: codex persists the conversation (including the context above) to local session files under `~/.codex/sessions/`. Deleting those files is safe — the next question transparently rebuilds the session from `~/.aside/chats.jsonl`.

Chat follow-ups also feed into the local preference memory in two ways:
- The profile text (`preference-profile.md`) notes which cards you followed up on and detects question-style signals (implementation-focused, comparison-oriented, first-principles curious). This is computed locally, no LLM call.
- The idle reflection job (`distillChatClaims`) periodically sends your recent user-role questions to the configured agent to distill durable taste claims. These claims are stored locally in `preference-claims.jsonl` alongside feedback-distilled claims.

## Before Sharing Logs Or Repos

Do not commit or share:

- `ASIDE_DATA_DIR`
- generated HTML diagnostics
- screenshots
- `.playwright-mcp`
- `out` or other build output
- runtime logs

Use a fresh data directory when creating public demos:

```bash
ASIDE_DATA_DIR=/tmp/aside-public-demo npm run dev
```

## Deleting Local Data

Stop the app, then remove the data directory:

```bash
rm -rf ~/.aside
```

If you changed `ASIDE_DATA_DIR`, remove that directory instead.
