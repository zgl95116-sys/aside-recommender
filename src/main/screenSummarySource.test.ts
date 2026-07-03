import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildSummaryFileName,
  buildSummarizeArgs,
  buildSummarizePrompt,
  buildTimeline,
  effectiveBlocklist,
  isLikelySameScene,
  pickFrames,
  redactSample,
  shouldCaptureFrame,
} from "../../scripts/screen-summary-source.mjs";
import { isLiveSummaryFile, listSummaryFiles, summaryTimestampMs } from "./chronicleWatcher";

const SCRIPT = path.resolve(__dirname, "../../scripts/screen-summary-source.mjs");
const MOCK_AGENT = path.resolve(__dirname, "../../scripts/mock-agent.mjs");

type Sample = {
  at: string; app: string | null; title: string | null; url: string | null; frame: string | null;
};
const sample = (p: Partial<Sample>): Sample => ({
  at: "2026-07-03T02:00:00.000Z", app: "Code", title: "index.ts", url: null, frame: null, ...p,
});

describe("screen-summary-source helpers", () => {
  it("generates file names the watcher accepts as live", () => {
    const name = buildSummaryFileName(new Date());
    const file = path.join("/tmp", name);
    expect(summaryTimestampMs(file)).not.toBeNull();
    expect(isLiveSummaryFile(file)).toBe(true);
  });

  it("builds codex exec args attaching every frame plus output file", () => {
    const args = buildSummarizeArgs(["/tmp/a.jpg", "/tmp/b.jpg"], "/tmp/out.txt");
    expect(args).toContain("exec");
    expect(args.filter(a => a === "-i")).toHaveLength(2);
    expect(args[args.indexOf("-i") + 1]).toBe("/tmp/a.jpg");
    const o = args.indexOf("--output-last-message");
    expect(args[o + 1]).toBe("/tmp/out.txt");
    expect(args[args.length - 1]).toBe("-");
  });
});

describe("buildTimeline", () => {
  it("merges consecutive samples of the same window into one range", () => {
    const lines = buildTimeline([
      sample({ at: "2026-07-03T02:00:00Z" }),
      sample({ at: "2026-07-03T02:01:15Z" }),
      sample({ at: "2026-07-03T02:02:30Z", app: "Safari", title: "arxiv.org" }),
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/02:00.*02:01.*Code — index\.ts/);
    expect(lines[1]).toMatch(/02:02.*Safari — arxiv\.org/);
  });

  it("renders unknown metadata gracefully", () => {
    const lines = buildTimeline([sample({ app: null, title: null })]);
    expect(lines[0]).toMatch(/unknown/);
  });

  it("includes the browser URL when present", () => {
    const lines = buildTimeline([sample({ app: "Safari", title: "arXiv", url: "https://arxiv.org/abs/1" })]);
    expect(lines[0]).toContain("https://arxiv.org/abs/1");
  });
});

describe("isLikelySameScene", () => {
  it("treats near-identical frame sizes in the same window as one scene", () => {
    expect(isLikelySameScene(100_000, 101_000)).toBe(true);
    expect(isLikelySameScene(100_000, 110_000)).toBe(false);
    expect(isLikelySameScene(null, 100_000)).toBe(false);
  });
});

describe("effectiveBlocklist", () => {
  it("always includes sensitive defaults and appends env entries", () => {
    const bl = effectiveBlocklist("MyBank, Signal");
    expect(bl).toContain("1password");
    expect(bl).toContain("keychain access");
    expect(bl).toContain("mybank");
    expect(bl).toContain("signal");
  });
  it("returns just the defaults for empty env", () => {
    expect(effectiveBlocklist("")).toContain("1password");
  });
});

describe("shouldCaptureFrame", () => {
  it("captures on context change and heartbeat, not on identical window", () => {
    const prev = sample({});
    expect(shouldCaptureFrame(null, sample({}), 1)).toBe(true); // first sample
    expect(shouldCaptureFrame(prev, sample({ title: "other.ts" }), 1)).toBe(true);
    expect(shouldCaptureFrame(prev, sample({}), 2)).toBe(false); // same window
    expect(shouldCaptureFrame(prev, sample({}), 4)).toBe(true); // heartbeat every 4th
  });
});

describe("pickFrames", () => {
  it("keeps at most cap frames, preferring the most recent", () => {
    const samples = Array.from({ length: 9 }, (_, i) =>
      sample({ at: `2026-07-03T02:0${i}:00Z`, frame: `/tmp/f${i}.jpg` }));
    const picked = pickFrames(samples, 3);
    expect(picked).toHaveLength(3);
    expect(picked[picked.length - 1]).toBe("/tmp/f8.jpg");
  });

  it("ignores samples without frames", () => {
    expect(pickFrames([sample({ frame: null })], 3)).toHaveLength(0);
  });
});

describe("redactSample", () => {
  it("redacts title, url, and frame for blocklisted apps", () => {
    const s = sample({ app: "1Password", url: "https://vault.example", frame: "/tmp/f.jpg" });
    const r = redactSample(s, ["1password", "keychain access"]);
    expect(r.title).toBe("[redacted]");
    expect(r.url).toBeNull();
    expect(r.frame).toBeNull();
  });

  it("passes non-blocklisted samples through", () => {
    const s = sample({ frame: "/tmp/f.jpg" });
    expect(redactSample(s, ["1password"])).toEqual(s);
  });
});

describe("buildSummarizePrompt", () => {
  it("contains the Chronicle-shaped template, timeline, and previous summary tail", () => {
    const p = buildSummarizePrompt({
      timeline: ["02:00–02:09 Code — index.ts"],
      prevSummaryTail: "PREV_TAIL",
      frameCount: 2,
    });
    expect(p).toContain("## Memory summary");
    expect(p).toContain("### Context of everything that came before this recording");
    expect(p).toContain("### Important non-obvious context about the user");
    expect(p).toContain("## Recording summary");
    expect(p).toContain("## Citations");
    expect(p).toContain("02:00–02:09 Code — index.ts");
    expect(p).toContain("PREV_TAIL");
    expect(p).toContain("2 screenshot");
  });

  it("omits the previous-summary block when there is none", () => {
    const p = buildSummarizePrompt({ timeline: [], prevSummaryTail: "", frameCount: 0 });
    expect(p).not.toContain("Previous summary");
  });
});

describe("screen-summary-source --once", () => {
  it("captures, summarizes via the agent, and writes a contract-named summary", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-sss-"));
    const summaryDir = path.join(dir, "summaries");
    const fakeShot = path.join(dir, "fake-screenshot.jpg");
    fs.writeFileSync(fakeShot, "not-a-real-jpg");

    const r = await new Promise<{ code: number | null; out: string }>((resolve) => {
      const child = spawn(process.execPath, [SCRIPT, "--once"], {
        env: {
          ...process.env,
          ASIDE_SUMMARY_DIR: summaryDir,
          ASIDE_CAPTURE_CMD: `cp ${fakeShot}`,
          ASIDE_AGENT_BIN: MOCK_AGENT,
        },
      });
      let out = "";
      child.stdout.on("data", b => { out += b.toString(); });
      child.stderr.on("data", b => { out += b.toString(); });
      child.on("close", code => resolve({ code, out }));
    });

    expect(r.code).toBe(0);
    const files = listSummaryFiles(summaryDir);
    expect(files).toHaveLength(1);
    expect(isLiveSummaryFile(files[0])).toBe(true);
    expect(fs.readFileSync(files[0], "utf8").trim().length).toBeGreaterThan(0);
  }, 15_000);
});
