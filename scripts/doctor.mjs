import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ensureDemoFixture } from "./demo-fixture.mjs";

const SUMMARY_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-.+-10min-memory-summary\.md$/;

function expandHome(input) {
  if (input === "~") return os.homedir();
  if (input.startsWith("~/")) return path.join(os.homedir(), input.slice(2));
  return input;
}

function readDotEnv(file = path.join(process.cwd(), ".env")) {
  const env = {};
  let raw = "";
  try { raw = fs.readFileSync(file, "utf8"); }
  catch { return env; }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function commandExists(command) {
  if (!command) return false;
  if (command.includes("/") || command.startsWith(".")) return fs.existsSync(expandHome(command));
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    const candidates = process.platform === "win32" ? [command, `${command}.cmd`, `${command}.exe`] : [command];
    if (candidates.some((candidate) => fs.existsSync(path.join(dir, candidate)))) return true;
  }
  return false;
}

function canWriteDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.aside-doctor-${Date.now()}`);
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

const useDemo = process.argv.includes("--demo");
const dotenv = readDotEnv();
const env = { ...dotenv, ...process.env };
let demo = null;
if (useDemo) {
  demo = ensureDemoFixture();
  Object.assign(env, demo.env);
}

const dataDir = path.resolve(expandHome(env.ASIDE_DATA_DIR || "~/.aside"));
const summaryDir = path.resolve(expandHome(env.ASIDE_SUMMARY_DIR || env.ASIDE_CHRONICLE_DIR || "~/.codex/memories/extensions/chronicle/resources"));
const profileFile = path.resolve(expandHome(env.ASIDE_MEMORY_SUMMARY_FILE || "~/.codex/memories/memory_summary.md"));
const agentBin = env.ASIDE_AGENT_BIN || "codex";
const failures = [];
const warnings = [];

function pass(message) { console.log(`✓ ${message}`); }
function warn(message) { warnings.push(message); console.log(`! ${message}`); }
function fail(message) { failures.push(message); console.log(`✗ ${message}`); }

console.log(`Aside doctor${useDemo ? " (demo mode)" : ""}`);
console.log("");

const major = Number(process.versions.node.split(".")[0]);
if (major >= 20) pass(`Node ${process.versions.node}`);
else fail(`Node ${process.versions.node}; Node 20+ is required`);

if (process.platform === "darwin") pass("macOS detected");
else warn(`platform is ${process.platform}; the Electron overlay is currently tested on macOS`);

if (fs.existsSync(path.join(process.cwd(), "package.json"))) pass("package.json found");
else fail("run doctor from the repository root");

if (fs.existsSync(path.join(process.cwd(), "node_modules"))) pass("node_modules present");
else fail("dependencies are missing; run npm install");

if (canWriteDir(dataDir)) pass(`data dir writable: ${dataDir}`);
else fail(`data dir is not writable: ${dataDir}`);

if (fs.existsSync(summaryDir)) {
  const summaries = fs.readdirSync(summaryDir).filter((f) => SUMMARY_RE.test(f));
  if (summaries.length) pass(`summary dir has ${summaries.length} compatible file(s): ${summaryDir}`);
  else warn(`summary dir exists but has no *-10min-memory-summary.md files: ${summaryDir}`);
} else {
  fail(`summary dir does not exist: ${summaryDir}`);
}

if (fs.existsSync(profileFile)) pass(`memory profile file found: ${profileFile}`);
else warn(`memory profile file not found (optional): ${profileFile}`);

if (commandExists(agentBin)) {
  pass(`agent command found: ${agentBin}`);
  if (agentBin === "codex") {
    const version = spawnSync(agentBin, ["--version"], { encoding: "utf8" });
    if (version.status === 0) pass(`codex version: ${(version.stdout || version.stderr).trim()}`);
    else warn("codex is on PATH but --version failed; make sure it is logged in before real recommendations");
  }
} else if (useDemo) {
  warn(`agent command not found: ${agentBin}; seeded demo UI still works, real recommendations will not`);
} else {
  fail(`agent command not found: ${agentBin}; install Codex CLI or set ASIDE_AGENT_BIN`);
}

console.log("");
if (demo) {
  console.log(`Demo env file: ${demo.envFile}`);
  console.log("Run: npm run demo");
}

if (failures.length) {
  console.log("");
  console.log(`${failures.length} blocking issue(s), ${warnings.length} warning(s).`);
  process.exit(1);
}

console.log("");
console.log(`Ready with ${warnings.length} warning(s).`);
