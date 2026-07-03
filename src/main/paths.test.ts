import { describe, it, expect, afterEach } from "vitest";
import * as paths from "./paths";

describe("paths", () => {
  afterEach(() => {
    delete process.env.ASIDE_DATA_DIR;
    delete process.env.ASIDE_SUMMARY_DIR;
    delete process.env.ASIDE_CHRONICLE_DIR;
    delete process.env.ASIDE_MEMORY_SUMMARY_FILE;
  });

  it("exposes chronicle resource dir under ~/.codex", () => {
    expect(paths.chronicleResourcesDir()).toMatch(/\.codex\/memories\/extensions\/chronicle\/resources$/);
  });
  it("exposes memory_summary path under ~/.codex", () => {
    expect(paths.memorySummaryPath()).toMatch(/\.codex\/memories\/memory_summary\.md$/);
  });
  it("exposes ~/.aside data files", () => {
    expect(paths.asideDir()).toMatch(/\.aside$/);
    expect(paths.scenesPath()).toMatch(/\.aside\/scenes\.json$/);
    expect(paths.goalsPath()).toMatch(/\.aside\/goals\.md$/);
    expect(paths.preferenceProfilePath()).toMatch(/\.aside\/preference-profile\.md$/);
    expect(paths.feedbackPath()).toMatch(/\.aside\/feedback\.jsonl$/);
    expect(paths.cardsPath()).toMatch(/\.aside\/cards\.jsonl$/);
    expect(paths.logsDir()).toMatch(/\.aside\/logs$/);
    expect(paths.runtimeLockPath()).toMatch(/\.aside\/runtime\.lock$/);
    expect(paths.summaryLocksDir()).toMatch(/\.aside\/summary-locks$/);
    expect(paths.summaryCursorPath()).toMatch(/\.aside\/summary-cursor\.json$/);
  });
  it("prefers ASIDE_SUMMARY_DIR over the legacy ASIDE_CHRONICLE_DIR name", () => {
    process.env.ASIDE_SUMMARY_DIR = "~/generic-summaries";
    process.env.ASIDE_CHRONICLE_DIR = "~/chronicle-summaries";
    expect(paths.chronicleResourcesDir()).toMatch(/generic-summaries$/);
  });

  it("still honors the legacy ASIDE_CHRONICLE_DIR name alone", () => {
    process.env.ASIDE_CHRONICLE_DIR = "~/chronicle-summaries";
    expect(paths.chronicleResourcesDir()).toMatch(/chronicle-summaries$/);
  });

  it("allows public builds to override data and input locations", () => {
    process.env.ASIDE_DATA_DIR = "~/custom-aside";
    process.env.ASIDE_CHRONICLE_DIR = "~/summaries";
    process.env.ASIDE_MEMORY_SUMMARY_FILE = "~/profile.md";

    expect(paths.asideDir()).toMatch(/custom-aside$/);
    expect(paths.cardsPath()).toMatch(/custom-aside\/cards\.jsonl$/);
    expect(paths.chronicleResourcesDir()).toMatch(/summaries$/);
    expect(paths.memorySummaryPath()).toMatch(/profile\.md$/);
  });
});
