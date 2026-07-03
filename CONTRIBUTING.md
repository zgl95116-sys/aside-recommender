# Contributing to OpenAside

Thanks for your interest! Bug reports, fixes, and focused features are all welcome.

## Local Setup

```bash
git clone https://github.com/zgl95116-sys/openaside.git
cd openaside
npm install
npm run demo     # seeded demo with the bundled mock agent — no AI account needed
```

Node.js 20+ is required. The floating overlay targets macOS; the browser mock mode (`http://localhost:5173/?mock=1` under `npm run dev`) works anywhere.

## Before You Send a PR

```bash
npm test
npm run typecheck
npm run lint
npm run format:check
```

All four must pass. New behavior needs tests — this repo is built test-first, and PRs that change `src/` without touching a `.test.ts` file will be asked about it.

If your change affects recommendation quality (prompts, scoring, gating), run the replay harness and mention what changed:

```bash
npm run replay -- 3
```

## Guidelines

- Keep PRs focused: one fix or one feature per PR.
- Match the existing style; `npm run format` and `npm run lint:fix` do most of it.
- Commit messages describe behavior, not files ("Fix null URL crash in card open", not "update index.ts").
- Anything that adds new data to agent prompts must update [docs/privacy.md](docs/privacy.md) in the same PR.
- New dependencies need a justification in the PR description.

## Reporting Bugs

Use the bug report issue template. Logs live in `ASIDE_DATA_DIR/logs/` — scrub them before pasting; they can contain your screen-summary text.

## Security Issues

Please do not open public issues for vulnerabilities — see [SECURITY.md](SECURITY.md).
