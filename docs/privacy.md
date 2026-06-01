# Privacy

Aside is local-first, not local-only.

The app stores its state locally under `ASIDE_DATA_DIR`, but recommendation generation calls the configured agent command. With the default `codex` command, prompt text can be sent to the model provider used by your Codex CLI account.

## Data Stored Locally

The data directory contains:

- `goals.md`
- `scenes.json`
- `preference-profile.md`
- `cards.jsonl`
- `feedback.jsonl`
- `summary-cursor.json`
- runtime logs and lock files

Generated cards, goals, feedback, and logs may include private work context, URLs, document titles, and summarized screen activity.

## Data Sent To The Agent

Each agent call can include:

- recent screen-memory summaries from `ASIDE_CHRONICLE_DIR`
- the optional long-term profile from `ASIDE_MEMORY_SUMMARY_FILE`
- goals from `goals.md`
- recent open/dislike feedback
- recent card titles and URLs
- scene prompts

Do not run Aside on machines or summary directories that contain information you are not allowed to send to your configured model provider.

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
