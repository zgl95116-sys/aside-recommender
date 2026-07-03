import os from "node:os";
import path from "node:path";

const home = os.homedir();

function expandHome(input: string): string {
  if (input === "~") return home;
  if (input.startsWith("~/")) return path.join(home, input.slice(2));
  return input;
}

function envPath(name: string, fallback: string): string {
  const value = process.env[name]?.trim();
  return value ? path.resolve(expandHome(value)) : fallback;
}

const defaultCodexDir = () => path.join(home, ".codex");
const defaultAsideDir = () => path.join(home, ".aside");

// Summary source is provider-agnostic; ASIDE_SUMMARY_DIR is the public name.
// ASIDE_CHRONICLE_DIR is kept as a legacy alias for existing setups.
export const chronicleResourcesDir = () => envPath(
  "ASIDE_SUMMARY_DIR",
  envPath(
    "ASIDE_CHRONICLE_DIR",
    path.join(defaultCodexDir(), "memories", "extensions", "chronicle", "resources"),
  ),
);
export const memorySummaryPath = () => envPath(
  "ASIDE_MEMORY_SUMMARY_FILE",
  path.join(defaultCodexDir(), "memories", "memory_summary.md"),
);

export const asideDir = () => envPath("ASIDE_DATA_DIR", defaultAsideDir());
export const scenesPath = () => path.join(asideDir(), "scenes.json");
export const goalsPath = () => path.join(asideDir(), "goals.md");
export const preferenceProfilePath = () => path.join(asideDir(), "preference-profile.md");
export const preferenceClaimsPath = () => path.join(asideDir(), "preference-claims.json");
export const feedbackPath = () => path.join(asideDir(), "feedback.jsonl");
export const cardsPath = () => path.join(asideDir(), "cards.jsonl");
export const eventsPath = () => path.join(asideDir(), "events.jsonl");
export const chatsPath = () => path.join(asideDir(), "chats.jsonl");
export const logsDir = () => path.join(asideDir(), "logs");
export const runtimeLockPath = () => path.join(asideDir(), "runtime.lock");
export const summaryLocksDir = () => path.join(asideDir(), "summary-locks");
export const windowStatePath = () => path.join(asideDir(), "window.json");
export const summaryCursorPath = () => path.join(asideDir(), "summary-cursor.json");
