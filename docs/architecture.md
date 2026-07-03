# Architecture

OpenAside has three main loops: summary ingestion, recommendation generation, and feedback learning.

```mermaid
flowchart TD
  A["Markdown summary files"] --> B["ChronicleWatcher"]
  B --> C["processSummary"]
  C --> D["summary cursor + locks"]
  D --> E["refresh preference-profile.md"]
  E --> F["scene candidate filtering"]
  F --> G["meta-selector agent call"]
  G --> H["Pipeline.runOnce"]
  H --> I["context loader"]
  I --> J["prompt builder"]
  J --> K["agent command"]
  K --> L["schema validation"]
  L --> M["resource/title/dislike filters"]
  M --> N["cards.jsonl"]
  N --> O["Electron renderer"]
```

## Main Modules

- `src/main/index.ts` wires Electron, IPC, status, summary watching, and process locks.
- `src/main/chronicleWatcher.ts` lists and watches Markdown summary files.
- `src/main/metaSelector.ts` chooses which scenes, if any, should run for the current summary.
- `src/main/pipeline.ts` generates one recommendation card for one scene and applies deterministic filters.
- `src/main/contextLoader.ts` loads summaries, goals, profile, preference profile, history, and feedback.
- `src/main/prompts.ts` contains prompt templates.
- `src/main/recommender.ts` shells out to the configured agent command. Codex CLI is the default adapter.
- `src/main/chatService.ts`, `chatEngine.ts`, `chatContext.ts`, and `chatStore.ts` power in-panel card chat: first turn injects full context, later turns resume the persisted codex session (`codex exec resume`).
- `src/main/cardStore.ts`, `feedbackStore.ts`, `goalsStore.ts`, and `sceneStore.ts` manage local state.
- `src/renderer/*` renders the floating card UI and settings panel.

## Summary Input Contract

OpenAside expects Markdown files in `ASIDE_SUMMARY_DIR`. File names should be time-sortable; Chronicle-style names work well:

```text
2026-06-01T12-00-00-demo-10min-memory-summary.md
```

The file content can be plain Markdown. The app truncates each summary before sending it to the agent.

## Agent Output Contract

Recommendation calls must return JSON shaped like:

```json
{
  "should_recommend": true,
  "reasoning": "why this is worth showing now",
  "card": {
    "title": "Short title",
    "summary": "Two or three concise sentences.",
    "url": "https://example.com",
    "why_relevant": "why this matches the current context",
    "tags": ["agent", "tooling"],
    "source_type": "news"
  }
}
```

`source_type` must be one of `paper`, `github`, `blog`, `news`, or `other`.
