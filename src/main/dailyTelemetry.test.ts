import { describe, it, expect } from "vitest";
import { DailyTelemetryCounter, instrumentRunAgent } from "./dailyTelemetry";
import type { AgentTelemetry, RunAgentOpts, RunAgentResult } from "./recommender";

function telemetry(costUsd: number | null): AgentTelemetry {
  return { durationSec: 2, costUsd, webSearch: null, webFetch: null, numTurns: null };
}

describe("DailyTelemetryCounter", () => {
  it("starts at zero for the current day", () => {
    const c = new DailyTelemetryCounter(() => new Date("2026-06-10T08:00:00Z"));
    expect(c.snapshot()).toEqual({ day: "2026-06-10", callCount: 0, cardCount: 0, costUsd: 0 });
  });

  it("accumulates calls, cards and cost independently", () => {
    const c = new DailyTelemetryCounter(() => new Date("2026-06-10T08:00:00Z"));
    c.bump("call");
    c.bump("call");
    c.bump("card");
    c.bump("cost", 0.5);
    c.bump("cost", 0.25);
    expect(c.snapshot()).toEqual({ day: "2026-06-10", callCount: 2, cardCount: 1, costUsd: 0.75 });
  });

  it("rolls the day over on snapshot even without a bump", () => {
    let now = "2026-06-10T23:59:00Z";
    const c = new DailyTelemetryCounter(() => new Date(now));
    c.bump("call");
    now = "2026-06-11T00:01:00Z";
    expect(c.snapshot()).toEqual({ day: "2026-06-11", callCount: 0, cardCount: 0, costUsd: 0 });
  });

  it("resets all counters when the day rolls over", () => {
    let now = "2026-06-10T23:59:00Z";
    const c = new DailyTelemetryCounter(() => new Date(now));
    c.bump("call");
    c.bump("cost", 1.2);
    now = "2026-06-11T00:01:00Z";
    c.bump("card");
    expect(c.snapshot()).toEqual({ day: "2026-06-11", callCount: 0, cardCount: 1, costUsd: 0 });
  });
});

describe("instrumentRunAgent", () => {
  it("counts the call and its cost on success, passing opts and result through", async () => {
    const c = new DailyTelemetryCounter(() => new Date("2026-06-10T08:00:00Z"));
    const ok: RunAgentResult = {
      kind: "ok",
      response: { should_recommend: false, reasoning: "quiet", card: null },
      rawStdout: "{}",
      telemetry: telemetry(0.12),
    };
    let received: RunAgentOpts | null = null;
    const wrapped = instrumentRunAgent(async (opts) => { received = opts; return ok; }, c);

    const res = await wrapped({ prompt: "hello" });

    expect(received).toEqual({ prompt: "hello" });
    expect(res).toBe(ok);
    expect(c.snapshot()).toMatchObject({ callCount: 1, costUsd: 0.12 });
  });

  it("counts failed calls too, without cost when none is reported", async () => {
    const c = new DailyTelemetryCounter(() => new Date("2026-06-10T08:00:00Z"));
    const timeout: RunAgentResult = { kind: "timeout", telemetry: telemetry(null) };
    const wrapped = instrumentRunAgent(async () => timeout, c);

    const res = await wrapped({ prompt: "hi" });

    expect(res).toBe(timeout);
    expect(c.snapshot()).toMatchObject({ callCount: 1, costUsd: 0 });
  });
});
