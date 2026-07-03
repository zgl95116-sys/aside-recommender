import { describe, it, expect } from "vitest";
import { parseReasonResponse, inferReasonCode } from "./inferReasonCode";
import type { RunAgentOpts, RunAgentResult } from "./recommender";

describe("parseReasonResponse", () => {
  it("returns the code for a valid reason code", () => {
    expect(parseReasonResponse('{"code":"duplicate"}')).toBe("duplicate");
  });

  it("returns null for an explicit 'none'", () => {
    expect(parseReasonResponse('{"code":"none"}')).toBeNull();
  });

  it("returns null for an unknown code", () => {
    expect(parseReasonResponse('{"code":"whatever"}')).toBeNull();
  });

  it("returns null when confidence is below the threshold", () => {
    expect(parseReasonResponse('{"code":"irrelevant","confidence":0.3}')).toBeNull();
  });

  it("keeps a valid code when confidence is high enough", () => {
    expect(parseReasonResponse('{"code":"too-generic","confidence":0.9}')).toBe("too-generic");
  });

  it("unwraps a CLI {result} envelope and code fences", () => {
    expect(parseReasonResponse('{"result":"```json\\n{\\"code\\":\\"bad-timing\\"}\\n```"}')).toBe("bad-timing");
  });

  it("returns null on unparseable output", () => {
    expect(parseReasonResponse("not json at all")).toBeNull();
  });
});

const TEL = { durationSec: 0, costUsd: null, webSearch: null, webFetch: null, numTurns: null };
const DUMMY_RESPONSE = { should_recommend: false, reasoning: "", card: null };

function agentReturning(rawStdout: string): (o: RunAgentOpts) => Promise<RunAgentResult> {
  return async () => ({ kind: "ok", response: DUMMY_RESPONSE, rawStdout, telemetry: TEL });
}

describe("inferReasonCode", () => {
  it("returns the classified code when the agent answers with a valid code", async () => {
    const code = await inferReasonCode({
      reason: "推过好几次了", cardTitle: "Screenpipe", runAgent: agentReturning('{"code":"duplicate"}'),
    });
    expect(code).toBe("duplicate");
  });

  it("returns null when the agent answers 'none'", async () => {
    const code = await inferReasonCode({
      reason: "随便写写", cardTitle: "X", runAgent: agentReturning('{"code":"none"}'),
    });
    expect(code).toBeNull();
  });

  it("returns null (never throws) when the agent call fails", async () => {
    const code = await inferReasonCode({
      reason: "太泛了", cardTitle: "Puppeteer",
      runAgent: async () => ({ kind: "auth-error", httpStatus: 401, message: "no", telemetry: TEL }),
    });
    expect(code).toBeNull();
  });

  it("does not call the agent when the reason text is empty", async () => {
    let called = 0;
    const code = await inferReasonCode({
      reason: "   ", cardTitle: "X",
      runAgent: async () => { called++; return { kind: "ok", response: DUMMY_RESPONSE, rawStdout: '{"code":"duplicate"}', telemetry: TEL }; },
    });
    expect(code).toBeNull();
    expect(called).toBe(0);
  });

  it("passes the reason text and card title into the agent prompt", async () => {
    let seen = "";
    await inferReasonCode({
      reason: "最近GUI", cardTitle: "Agent-S 框架",
      runAgent: async (o) => { seen = o.prompt; return { kind: "ok", response: DUMMY_RESPONSE, rawStdout: '{"code":"duplicate"}', telemetry: TEL }; },
    });
    expect(seen).toContain("最近GUI");
    expect(seen).toContain("Agent-S 框架");
  });
});
