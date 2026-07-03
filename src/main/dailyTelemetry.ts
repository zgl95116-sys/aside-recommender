import type { DailyTelemetry } from "@shared/types";
import type { RunAgentOpts, RunAgentResult } from "./recommender";

/**
 * In-memory per-day counters surfaced in the status panel. Resets whenever a
 * bump lands on a new day; not persisted across restarts by design.
 */
export class DailyTelemetryCounter {
  private state: DailyTelemetry;

  constructor(private now: () => Date = () => new Date()) {
    this.state = this.fresh();
  }

  private fresh(): DailyTelemetry {
    return { day: this.today(), callCount: 0, cardCount: 0, costUsd: 0 };
  }

  private today(): string {
    return this.now().toISOString().slice(0, 10);
  }

  bump(kind: "call" | "card" | "cost", value = 1): void {
    if (this.state.day !== this.today()) this.state = this.fresh();
    if (kind === "call") this.state.callCount++;
    else if (kind === "card") this.state.cardCount++;
    else this.state.costUsd += value;
  }

  snapshot(): DailyTelemetry {
    if (this.state.day !== this.today()) this.state = this.fresh();
    return { ...this.state };
  }
}

/**
 * Wrap a runAgent fn so every completed call — pipeline scene runs, duplicate
 * retries and meta-selector calls alike — bumps callCount, plus costUsd when
 * the CLI reports a cost.
 */
export function instrumentRunAgent(
  runAgent: (opts: RunAgentOpts) => Promise<RunAgentResult>,
  counter: DailyTelemetryCounter,
): (opts: RunAgentOpts) => Promise<RunAgentResult> {
  return async (opts) => {
    const res = await runAgent(opts);
    counter.bump("call");
    if (res.telemetry.costUsd != null) counter.bump("cost", res.telemetry.costUsd);
    return res;
  };
}
