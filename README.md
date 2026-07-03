# OpenAside

> Ambient AI cards from your screen memory — local-first, backend-agnostic, learns what you actually open.

[![CI](https://github.com/zgl95116-sys/openaside/actions/workflows/ci.yml/badge.svg)](https://github.com/zgl95116-sys/openaside/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform](https://img.shields.io/badge/platform-macOS-lightgrey)
![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)

OpenAside is a local-first desktop recommender. It watches your screen-memory summaries, decides whether _this moment_ is worth an interruption, and floats a small card — one useful link or checklist — in the corner of your screen. Every open, skip, dislike, and follow-up question feeds a local memory that makes the next card better.

![OpenAside architecture](docs/assets/architecture.svg)

It is designed for people who already have some way to produce periodic Markdown summaries of their work context — Chronicle (a Codex extension) works out of the box, the bundled screen source covers everyone else, and any tool that writes timestamped `.md` files can plug in.

## What It Does

- Reads recent screen-memory summaries from a local directory.
- Combines them with local goals, recommendation history, and open/dislike feedback.
- Uses an agent command (Codex CLI by default, or any CLI speaking the same protocol) to choose scenes and generate card JSON.
- Stores all app state locally under a configurable data directory.
- Shows passive click-to-open cards in an Electron overlay.
- Lets you ask follow-up questions on any card, answered by the same agent command with your memory and screen context.
- Learns from feedback: opens, post-open dwell, skips, one-tap dislike reasons, and follow-up chats are distilled into a local preference profile.

## Try It In Two Minutes

No AI account or summary source needed — the demo runs against a bundled mock agent and seeded demo data:

```bash
npm install
npm run demo
```

A small frameless rail floats near the bottom-right corner of your screen — that is the app. Hover it to preview cards, click to open the panel. Prefer a normal framed window with DevTools? `ASIDE_DEBUG_WINDOW=1 npm run demo`.

Demo data lives in `.aside-demo/` (gitignored). To exercise one full recommendation pass through the real pipeline:

```bash
npm run run:demo
```

## Run It For Real

You need:

- macOS (for the floating Electron overlay).
- Node.js 20+.
- A summary source that writes Markdown files, ideally every few minutes.
- An agent CLI: Codex CLI on `PATH` and logged in, or another compatible command via `ASIDE_AGENT_BIN`.

```bash
npm install
npm run setup    # guided: pick a summary source + AI backend, seed your goals
npm run dev
```

The wizard writes `.env` (backing up any existing one), seeds `goals.md`, and finishes with a `doctor` pass that verifies paths, permissions, and your agent command. Prefer manual setup? `cp .env.example .env`, edit it, then `npm run doctor`.

For browser-only UI testing without Electron IPC: `npm run dev`, then open `http://localhost:5173/?mock=1`.

## Configuration

Create `.env` from `.env.example`, or export variables before running.

| Variable                    | Default                                            | Meaning                                                                                                                                                         |
| --------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ASIDE_DATA_DIR`            | `~/.aside`                                         | Local state directory for scenes, cards, feedback, logs, locks, and window state.                                                                               |
| `ASIDE_SUMMARY_DIR`         | `~/.codex/memories/extensions/chronicle/resources` | Directory containing Markdown summary files. `ASIDE_CHRONICLE_DIR` is accepted as a legacy alias.                                                               |
| `ASIDE_MEMORY_SUMMARY_FILE` | `~/.codex/memories/memory_summary.md`              | Optional long-term profile file.                                                                                                                                |
| `ASIDE_AGENT_BIN`           | `codex`                                            | Command used for agent calls. Must accept the Codex CLI arguments used in `src/main/recommender.ts`; see `scripts/mock-agent.mjs` for a minimal implementation. |
| `ASIDE_CODEX_MODEL`         | Codex default                                      | Optional model name passed to `codex -m`.                                                                                                                       |
| `ASIDE_CODEX_REASONING`     | `low`                                              | Reasoning effort passed to Codex.                                                                                                                               |
| `ASIDE_CODEX_SEARCH`        | enabled                                            | Set to `0` to disable Codex web search.                                                                                                                         |
| `ASIDE_DEBUG_WINDOW`        | `0`                                                | Set to `1` for a normal framed debug window with DevTools.                                                                                                      |
| `ASIDE_OUTPUT_LANG`         | `zh`                                               | Language for generated card text. Set e.g. `en` for English cards.                                                                                              |

### Language

The project started Chinese-first: generated cards default to Chinese and a few UI controls (dislike reasons) are currently Chinese-only. `ASIDE_OUTPUT_LANG=en` switches card text to English; full UI i18n is on the roadmap. Docs and code are in English.

### Bring Your Own Summary Source

The summary contract is intentionally small: a directory of Markdown files whose names sort by time (e.g. `2026-07-02T14-30-00-….md`), each describing what the user was doing recently. Point `ASIDE_SUMMARY_DIR` at it and OpenAside picks up new files automatically.

Don't have a summary source? A reference implementation is included. It samples your frontmost app/window title (and browser URL) every ~75s, takes sparse screenshots on window changes, and every 10 minutes asks your multimodal agent CLI to write a structured memory of the interval — activity timeline, continuity with the previous summary, and per-activity sections:

```bash
npm run summaries:screen          # loop; Ctrl+C to stop
npm run summaries:screen -- --once   # single pass to test
```

On macOS, grant your terminal Screen Recording and Accessibility permissions first (System Settings → Privacy & Security). Screenshots are sent to your agent provider for summarization, then deleted locally. Password managers are blocklisted by default; extend with `ASIDE_CAPTURE_BLOCKLIST="App One,App Two"` (no screenshots, titles redacted while those apps are frontmost). Other knobs: `ASIDE_SAMPLE_INTERVAL_SEC`, `ASIDE_MAX_FRAMES`, and `ASIDE_CAPTURE_CMD` to swap the screenshot command on other platforms.

### Bring Your Own Agent

`ASIDE_AGENT_BIN` can be any executable that reads a prompt from stdin, writes its final message to the file given by `--output-last-message`, and exits 0. Bundled backends:

| Backend         | `ASIDE_AGENT_BIN`            | Notes                                                                                                      |
| --------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Codex CLI       | `codex` (default)            | Native protocol; web search                                                                                |
| Claude Code CLI | `./scripts/claude-agent.mjs` | Adapter over `claude -p`; sessions map to chat resume; `ASIDE_CLAUDE_MODEL` / `ASIDE_CLAUDE_TOOLS` to tune |
| Direct API      | `./scripts/api-agent.mjs`    | No CLI needed — see below                                                                                  |
| Mock            | `./scripts/mock-agent.mjs`   | Demo mode; also the ~70-line protocol reference                                                            |

### Direct API Mode (no agent CLI)

Prefer calling a model API directly? Point `ASIDE_AGENT_BIN` at the bundled bridge — it speaks the same protocol but fulfills calls over HTTP, including multimodal summaries and chat with resume:

```bash
# .env
ASIDE_AGENT_BIN=./scripts/api-agent.mjs
ASIDE_API_KEY=sk-ant-...              # or ANTHROPIC_API_KEY / OPENAI_API_KEY
ASIDE_API_MODEL=claude-opus-4-8       # default
# ASIDE_API_BASE=https://api.anthropic.com   # any OpenAI-compatible base works too
# ASIDE_API_FLAVOR=anthropic|openai          # auto-detected from base/model
```

Anthropic and OpenAI-compatible endpoints are both supported. Note: direct API mode has no web-search tool, so cards lean on the model's knowledge — agent CLIs with search (like Codex) tend to produce fresher links.

## Data Files

OpenAside writes local state into `ASIDE_DATA_DIR`:

- `scenes.json` — recommendation directions.
- `goals.md` — explicit user goals.
- `preference-profile.md` — short preference profile derived from opens, post-open dwell tiers, view time, skips, dislikes, recent card balance, and card-chat follow-ups.
- `cards.jsonl` — generated card history.
- `feedback.jsonl` — open/dislike/skip events.
- `events.jsonl` — local card content-view telemetry (preview/panel dwell).
- `chats.jsonl` — per-card follow-up chat turns.
- `replays/` — markdown reports from `npm run replay` (old vs new card comparisons).
- `summary-cursor.json` — summary files already processed.
- `logs/recommender-*.log` — runtime logs.

These files can contain private work context. Do not commit them.

## Development

```bash
npm test           # vitest unit + integration tests
npm run typecheck
npm run lint
npm run build
```

Useful scripts:

```bash
npm run doctor           # environment / setup diagnosis (--demo for demo mode)
npm run setup:demo       # generate demo fixture without starting the app
npm run run:now -- [sceneId] [summaryFile]   # one pipeline pass
npm run replay -- [count]                    # re-run history, compare old vs new cards
npm run measure:prompt   # prompt size accounting
```

`replay` re-runs the card pipeline for the last few historical (summary, scene) pairs and writes an old-vs-new comparison report — use it to check prompt or strategy changes before relying on them live.

## Privacy

OpenAside is local-first, but agent calls send prompt text to whatever provider backs your agent CLI. The prompt includes selected screen summaries, local goals, recent card titles/URLs, and recent feedback samples. Read [docs/privacy.md](docs/privacy.md) before sharing logs or enabling the app on sensitive machines.

## Architecture

See [docs/architecture.md](docs/architecture.md) for the recommendation pipeline and module map, and [docs/roadmap.md](docs/roadmap.md) for direction.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and PRs welcome.

## License

MIT. See [LICENSE](LICENSE).
