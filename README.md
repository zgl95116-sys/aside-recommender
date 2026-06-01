# Aside Recommender

Aside is a local-first desktop recommender. It watches a directory of screen-memory summaries, decides whether the moment is worth a recommendation, and shows a small floating card with a useful link or task checklist.

It is designed for people who already have some way to produce periodic summaries of their work context. Chronicle summaries are supported by default, but the app only needs Markdown files in a directory. Other summary sources can be wired in by writing compatible files.

## What It Does

- Reads recent screen-memory summaries from a local directory.
- Combines them with local goals, recommendation history, and open/dislike feedback.
- Uses an agent command, `codex` by default, to choose scenes and generate card JSON.
- Stores all app state locally under a configurable data directory.
- Shows passive click-to-open cards in an Electron overlay.

## Requirements

- macOS for the floating Electron overlay.
- Node.js 20+.
- A summary source that writes Markdown files, ideally every few minutes.
- Codex CLI on `PATH`, logged in, or another compatible command exposed via `ASIDE_AGENT_BIN`.

The default paths assume Chronicle/Codex Desktop conventions:

- summaries: `~/.codex/memories/extensions/chronicle/resources`
- long-term profile: `~/.codex/memories/memory_summary.md`
- Aside data: `~/.aside`

All of these can be changed with environment variables.

## Quick Start Paths

### 1. Try The Seeded Demo

This path does not require Chronicle or a real summary source. It creates local demo data, starts Electron, and shows seeded cards.

```bash
npm install
npm run demo
```

The demo data lives in `.aside-demo/`, which is ignored by git.

### 2. Check Your Real Setup

Use this before expecting real recommendations:

```bash
npm run doctor
```

For a self-contained demo readiness check:

```bash
npm run doctor:demo
```

### 3. Run With Your Own Summaries

```bash
npm install
cp .env.example .env
# edit .env so ASIDE_CHRONICLE_DIR points at your summary directory
npm run doctor
npm run dev
```

Then open the renderer at `http://localhost:5173/` or use the Electron window launched by `electron-vite`.

For browser-only UI testing without Electron IPC:

```bash
npm run dev
# open http://localhost:5173/?mock=1
```

### 4. Generate Demo Files Only

```bash
npm run setup:demo
```

This writes `.env.demo` and `.aside-demo/` without starting the app. You can copy `.env.demo` to `.env` or inspect the generated files.

## Configuration

Create `.env` from `.env.example`, or export variables before running.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ASIDE_DATA_DIR` | `~/.aside` | Local state directory for scenes, cards, feedback, logs, locks, and window state. |
| `ASIDE_CHRONICLE_DIR` | `~/.codex/memories/extensions/chronicle/resources` | Directory containing Markdown summary files. |
| `ASIDE_MEMORY_SUMMARY_FILE` | `~/.codex/memories/memory_summary.md` | Optional long-term profile file. |
| `ASIDE_AGENT_BIN` | `codex` | Command used for agent calls. Must accept the Codex CLI arguments used in `src/main/recommender.ts`. |
| `ASIDE_CODEX_MODEL` | Codex default | Optional model name passed to `codex -m`. |
| `ASIDE_CODEX_REASONING` | `low` | Reasoning effort passed to Codex. |
| `ASIDE_CODEX_SEARCH` | enabled | Set to `0` to disable Codex web search. |
| `ASIDE_DEBUG_WINDOW` | `0` | Set to `1` for a normal framed debug window with DevTools. |

## Data Files

Aside writes local state into `ASIDE_DATA_DIR`:

- `scenes.json` — recommendation directions.
- `goals.md` — explicit user goals.
- `preference-profile.md` — short preference profile derived from opens, dislikes, recent card balance, and summary dwell.
- `cards.jsonl` — generated card history.
- `feedback.jsonl` — open/dislike events.
- `summary-cursor.json` — summary files already processed.
- `logs/recommender-*.log` — runtime logs.

These files can contain private work context. Do not commit them.

## Development Commands

```bash
npm run dev
npm run demo
npm run setup:demo
npm run doctor
npm test
npm run typecheck
npm run lint
npm run build
```

Useful scripts:

```bash
npm run measure:prompt
npm run run:now -- [sceneId] [summaryFile]
npm run run:demo
```

`run:demo` performs one real recommendation against the generated demo summary. It requires the configured agent command to be installed and authenticated.

## Privacy

Aside is local-first, but agent calls can send prompt text to the configured agent provider. The prompt includes selected screen summaries, local goals, recent card titles/URLs, and recent feedback samples. Read [docs/privacy.md](docs/privacy.md) before sharing logs or enabling the app on sensitive machines.

## Architecture

See [docs/architecture.md](docs/architecture.md) for the recommendation pipeline and module map.

## License

MIT. See [LICENSE](LICENSE).
