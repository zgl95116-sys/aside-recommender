#!/usr/bin/env node
// Reference screen-summary source, v2 — approaching Chronicle-quality output
// without Chronicle: instead of one screenshot and one sentence, it covers the
// whole summarize window with an activity timeline plus sparse frames.
//
// Two cadences:
//   - sample tick (default 75s): frontmost app + window title via AppleScript
//     (degrades to null off-macOS); screenshot only on context change or
//     heartbeat — "sparse frames".
//   - summarize tick (default 10min): timeline + up to N distinct frames +
//     the tail of the previous summary (continuity) → agent CLI → a
//     Chronicle-shaped Markdown summary the OpenAside watcher picks up.
//
//   node scripts/screen-summary-source.mjs           # loop
//   node scripts/screen-summary-source.mjs --once    # one sample + summary
//
// Env:
//   ASIDE_SUMMARY_DIR           output dir            (default ~/.aside/summaries)
//   ASIDE_AGENT_BIN             multimodal agent CLI  (default codex)
//   ASIDE_CAPTURE_CMD           screenshot command, target path appended
//                               (default "screencapture -x -t jpg")
//   ASIDE_SUMMARY_INTERVAL_MIN  summarize cadence     (default 10)
//   ASIDE_SAMPLE_INTERVAL_SEC   sample cadence        (default 75)
//   ASIDE_MAX_FRAMES            frames per summary    (default 6)
//   ASIDE_CAPTURE_BLOCKLIST     comma-separated app names: no screenshots,
//                               titles redacted while such an app is frontmost
//
// macOS: grant your terminal Screen Recording (screenshots) and
// Accessibility (window titles) permissions in System Settings.
//
// Privacy: screenshots go to whatever provider backs your agent CLI, then are
// deleted locally. Summaries stay on disk — treat ASIDE_SUMMARY_DIR as private.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const HEARTBEAT_EVERY = 4; // capture every Nth sample even without context change
const PREV_TAIL_CHARS = 1200;
// Sensitive apps are never screenshotted and their titles/URLs are redacted,
// regardless of user config. ASIDE_CAPTURE_BLOCKLIST appends to this.
const DEFAULT_BLOCKLIST = ["1password", "keychain access", "passwords", "bitwarden", "keepassxc"];
// Same window + frame size within 2% ≈ same scene (zero-dependency stand-in
// for an SSIM gate) — skip the duplicate frame to save tokens.
const SAME_SCENE_SIZE_DELTA = 0.02;

function expandHome(p) {
  if (p === "~") return os.homedir();
  if (p?.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function summaryDir() {
  return path.resolve(expandHome(process.env.ASIDE_SUMMARY_DIR || "~/.aside/summaries"));
}

// Matches the watcher's SUMMARY_RE; the embedded timestamp is parsed as UTC.
export function buildSummaryFileName(now = new Date()) {
  const ts = now.toISOString().slice(0, 19).replaceAll(":", "-");
  return `${ts}-screen-10min-memory-summary.md`;
}

export function buildSummarizeArgs(imageFiles, outputFile) {
  return [
    "--ask-for-approval", "never",
    "exec",
    "--ignore-user-config",
    "--ignore-rules",
    "--sandbox", "read-only",
    "--skip-git-repo-check",
    "--ephemeral",
    "--color", "never",
    ...imageFiles.flatMap(f => ["-i", f]),
    "--output-last-message", outputFile,
    "-",
  ];
}

// ── Pure sampling/assembly helpers (unit-tested) ────────────────────────────

const hhmm = (iso) => {
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

const windowLabel = (s) => {
  const base = s.app || s.title ? `${s.app ?? "unknown"} — ${s.title ?? "unknown"}` : "unknown";
  return s.url ? `${base} (${s.url})` : base;
};

// Merge consecutive samples of the same window into "HH:MM–HH:MM app — title".
export function buildTimeline(samples) {
  const lines = [];
  let run = null;
  for (const s of samples) {
    const label = windowLabel(s);
    if (run && run.label === label) { run.end = s.at; continue; }
    if (run) lines.push(run);
    run = { label, start: s.at, end: s.at };
  }
  if (run) lines.push(run);
  return lines.map(r =>
    r.start === r.end
      ? `${hhmm(r.start)} ${r.label}`
      : `${hhmm(r.start)}–${hhmm(r.end)} ${r.label}`);
}

// Sparse frames: first sample, window change, or heartbeat.
export function shouldCaptureFrame(prev, cur, sampleIndex) {
  if (!prev) return true;
  if (sampleIndex % HEARTBEAT_EVERY === 0) return true;
  return windowLabel(prev) !== windowLabel(cur);
}

export function pickFrames(samples, cap) {
  const frames = samples.filter(s => s.frame).map(s => s.frame);
  return frames.slice(Math.max(0, frames.length - cap));
}

export function redactSample(s, blocklist) {
  const app = s.app?.toLowerCase() ?? "";
  if (!blocklist.some(b => app === b || app.includes(b))) return s;
  return { ...s, title: "[redacted]", url: null, frame: null };
}

export function effectiveBlocklist(envValue) {
  const extra = (envValue || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  return [...new Set([...DEFAULT_BLOCKLIST, ...extra])];
}

export function isLikelySameScene(prevBytes, curBytes) {
  if (prevBytes == null || curBytes == null) return false;
  return Math.abs(curBytes - prevBytes) / Math.max(prevBytes, 1) <= SAME_SCENE_SIZE_DELTA;
}

export function buildSummarizePrompt({ timeline, prevSummaryTail, frameCount }) {
  const prevBlock = prevSummaryTail
    ? `Previous summary (tail, for continuity — do not repeat it verbatim):\n"""\n${prevSummaryTail}\n"""\n\n`
    : "";
  const timelineBlock = timeline.length
    ? timeline.map(l => `- ${l}`).join("\n")
    : "- (no window metadata collected)";
  return `You are a screen-memory summarizer. Below is an activity timeline of the user's frontmost windows over the last interval (times are UTC), plus ${frameCount} screenshot(s) sampled from it. Write a Markdown memory of this interval.

${prevBlock}Activity timeline:
${timelineBlock}

Use EXACTLY this structure:

## Memory summary
### Context of everything that came before this recording
(1-3 sentences connecting this interval to the previous summary; if none, say this is the first recording.)
### Important non-obvious context about the user
(Bullet points: backstory, intent, or recurring patterns implied by the activity — not the todos themselves. Omit bullets you cannot support.)
## Recording summary
(One "### <activity heading>" section per distinct activity, each with concrete details: apps, files, pages, what progressed. Include time ranges like [HH:MM–HH:MM, app].)
## Citations
(Bullet list mapping claims to timeline entries or screenshots, e.g. "- 02:00–02:09 Code — index.ts".)

Ground every claim in the timeline or screenshots. Do not invent activity. Output only the Markdown.`;
}

// ── I/O ─────────────────────────────────────────────────────────────────────

function run(cmd, args, { stdin } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", b => { stdout += b.toString(); });
    child.stderr.on("data", b => { stderr += b.toString(); });
    child.stdin.on("error", () => {});
    if (stdin) child.stdin.write(stdin);
    child.stdin.end();
    child.on("error", e => resolve({ code: -1, stdout, stderr: String(e) }));
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}

async function frontmostWindow() {
  const script = `tell application "System Events"
    set p to first application process whose frontmost is true
    set appName to name of p
    set winTitle to ""
    try
      set winTitle to name of front window of p
    end try
    return appName & "\\n" & winTitle
  end tell`;
  const r = await run("osascript", ["-e", script]);
  if (r.code !== 0) return { app: null, title: null };
  const [app, title] = r.stdout.split("\n").map(s => s.trim());
  return { app: app || null, title: title || null };
}

const BROWSER_URL_SCRIPTS = {
  safari: 'tell application "Safari" to get URL of current tab of front window',
  "google chrome": 'tell application "Google Chrome" to get URL of active tab of front window',
  arc: 'tell application "Arc" to get URL of active tab of front window',
  "microsoft edge": 'tell application "Microsoft Edge" to get URL of active tab of front window',
};

async function activeBrowserUrl(app) {
  const script = BROWSER_URL_SCRIPTS[app?.toLowerCase() ?? ""];
  if (!script) return null;
  const r = await run("osascript", ["-e", script]);
  if (r.code !== 0) return null;
  const url = r.stdout.trim();
  return /^https?:\/\//.test(url) ? url : null;
}

async function captureFrame(imageFile) {
  // -m: main display only — less noise, smaller frames (focused-display
  // capture is what rewind-style tools converge on).
  const captureCmd = process.env.ASIDE_CAPTURE_CMD || "screencapture -x -m -t jpg";
  const [cmd, ...args] = captureCmd.split(/\s+/);
  const r = await run(cmd, [...args, imageFile]);
  if (r.code !== 0 || !fs.existsSync(imageFile)) {
    throw new Error(`capture failed (${captureCmd}): ${r.stderr || `exit ${r.code}`}`);
  }
  return imageFile;
}

async function summarize(frames, prompt) {
  const bin = expandHome(process.env.ASIDE_AGENT_BIN || "codex");
  const outputFile = path.join(os.tmpdir(), `aside-sss-${process.pid}-${Date.now()}.txt`);
  try {
    const r = await run(bin, buildSummarizeArgs(frames, outputFile), { stdin: prompt });
    if (r.code !== 0) throw new Error(`agent exit ${r.code}: ${r.stderr.slice(0, 400)}`);
    const text = fs.existsSync(outputFile) ? fs.readFileSync(outputFile, "utf8").trim() : "";
    if (!text) throw new Error("agent returned an empty summary");
    return text;
  } finally {
    try { fs.unlinkSync(outputFile); } catch {}
  }
}

function blocklist() {
  return effectiveBlocklist(process.env.ASIDE_CAPTURE_BLOCKLIST);
}

function frameDir() {
  const dir = path.join(os.tmpdir(), `aside-sss-frames-${process.pid}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function takeSample(samples, sampleIndex, state = {}) {
  const meta = await frontmostWindow();
  const url = await activeBrowserUrl(meta.app);
  let s = { at: new Date().toISOString(), app: meta.app, title: meta.title, url, frame: null };
  s = redactSample(s, blocklist());
  const prev = samples[samples.length - 1] ?? null;
  if (s.title !== "[redacted]" && shouldCaptureFrame(prev, s, sampleIndex)) {
    const file = path.join(frameDir(), `f-${sampleIndex}.jpg`);
    try {
      s.frame = await captureFrame(file);
      const bytes = fs.statSync(file).size;
      const sameWindow = prev && windowLabel(prev) === windowLabel(s);
      if (sameWindow && isLikelySameScene(state.lastFrameBytes ?? null, bytes)) {
        try { fs.unlinkSync(file); } catch {}
        s.frame = null; // duplicate scene — keep the metadata, drop the frame
      } else {
        state.lastFrameBytes = bytes;
      }
    } catch (e) { console.error(String(e.message ?? e)); }
  }
  samples.push(s);
  return s;
}

async function flushSummary(samples, prevSummaryTail) {
  const dir = summaryDir();
  fs.mkdirSync(dir, { recursive: true });
  const maxFrames = Number(process.env.ASIDE_MAX_FRAMES || 6);
  const frames = pickFrames(samples, maxFrames);
  const prompt = buildSummarizePrompt({
    timeline: buildTimeline(samples),
    prevSummaryTail,
    frameCount: frames.length,
  });
  const text = await summarize(frames, prompt);
  const file = path.join(dir, buildSummaryFileName());
  fs.writeFileSync(file, text.endsWith("\n") ? text : text + "\n");
  console.log(`wrote ${file} (${samples.length} samples, ${frames.length} frames)`);
  for (const f of frames) { try { fs.unlinkSync(f); } catch {} }
  samples.length = 0;
  return text.slice(-PREV_TAIL_CHARS);
}

async function main() {
  if (process.argv.includes("--once")) {
    const samples = [];
    await takeSample(samples, 1);
    await flushSummary(samples, "");
    return;
  }
  const sampleSec = Number(process.env.ASIDE_SAMPLE_INTERVAL_SEC || 75);
  const summarizeMin = Number(process.env.ASIDE_SUMMARY_INTERVAL_MIN || 10);
  console.log(`screen-summary-source v2: sample every ${sampleSec}s, summarize every ${summarizeMin}min → ${summaryDir()} (Ctrl+C to stop)`);
  const samples = [];
  const state = {};
  let prevTail = "";
  let sampleIndex = 0;
  let lastFlush = Date.now();
  for (;;) {
    sampleIndex += 1;
    try { await takeSample(samples, sampleIndex, state); }
    catch (e) { console.error(`sample failed: ${e.message ?? e}`); }
    if (Date.now() - lastFlush >= summarizeMin * 60_000 && samples.length) {
      try { prevTail = await flushSummary(samples, prevTail); }
      catch (e) {
        console.error(`summary failed: ${e.message ?? e}`);
        if (String(e).includes("capture failed")) {
          console.error("hint: on macOS, grant your terminal Screen Recording permission.");
        }
      }
      lastFlush = Date.now();
    }
    await new Promise(r => setTimeout(r, sampleSec * 1000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(String(e?.message ?? e)); process.exit(1); });
}
