import fs from "node:fs";
import path from "node:path";
import chokidar from "chokidar";

const SUMMARY_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-.+-10min-memory-summary\.md$/;
const SUMMARY_TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-.+-10min-memory-summary\.md$/;
const LIVE_SUMMARY_MAX_AGE_MS = 45 * 60_000;

export function listSummaryFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => SUMMARY_RE.test(f)).sort().map(f => path.join(dir, f));
}

export function pickNewest(dir: string): string | null {
  const all = listSummaryFiles(dir);
  return all.length ? all[all.length - 1] : null;
}

export function latestSummaryStatus(dir: string, nowMs = Date.now(), freshMs = 25 * 60_000) {
  const latest = pickNewest(dir);
  if (!latest) {
    return {
      file: null as string | null,
      mtime: null as string | null,
      ageSec: null as number | null,
      fresh: false,
    };
  }
  try {
    const stat = fs.statSync(latest);
    const ageSec = Math.max(0, Math.round((nowMs - stat.mtimeMs) / 1000));
    return {
      file: path.basename(latest),
      mtime: new Date(stat.mtimeMs).toISOString(),
      ageSec,
      fresh: ageSec * 1000 <= freshMs,
    };
  } catch {
    return {
      file: path.basename(latest),
      mtime: null as string | null,
      ageSec: null as number | null,
      fresh: false,
    };
  }
}

export function pickRecent(dir: string, n: number): string[] {
  const all = listSummaryFiles(dir);
  return all.slice(Math.max(0, all.length - n));
}

export function summaryTimestampMs(file: string): number | null {
  const m = path.basename(file).match(SUMMARY_TS_RE);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  return Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
}

export function isLiveSummaryFile(file: string, nowMs = Date.now(), maxAgeMs = LIVE_SUMMARY_MAX_AGE_MS): boolean {
  const ts = summaryTimestampMs(file);
  if (ts == null) return false;
  return nowMs - ts <= maxAgeMs;
}

export function pickSince(dir: string, sinceIso: string | null | undefined, limit: number): string[] {
  if (!sinceIso) return pickRecent(dir, limit);
  const sinceMs = Date.parse(sinceIso);
  if (!Number.isFinite(sinceMs)) return pickRecent(dir, limit);
  const picked = listSummaryFiles(dir).filter(f => {
    const ts = summaryTimestampMs(f);
    return ts != null && ts > sinceMs;
  });
  return picked.slice(Math.max(0, picked.length - limit));
}

export type NewSummaryHandler = (file: string) => void;

export class ChronicleWatcher {
  private watcher: chokidar.FSWatcher | null = null;
  constructor(private dir: string) {}
  start(onNew: NewSummaryHandler) {
    if (!fs.existsSync(this.dir)) return false;
    // usePolling avoids chokidar's broken fsevents path inside Electron's
    // bundled-with-fsevents environment ("Cannot read properties of undefined
    // reading 'SinceNow'"). Polling at 2s interval is fine for 10-min cadence.
    this.watcher = chokidar.watch(this.dir, {
      ignoreInitial: true,
      depth: 0,
      usePolling: true,
      interval: 2000,
      binaryInterval: 2000,
    });
    this.watcher.on("add", file => {
      if (!SUMMARY_RE.test(path.basename(file))) return;
      if (!isLiveSummaryFile(file)) return;
      try {
        const stat = fs.statSync(file);
        if (Date.now() - stat.mtimeMs > 30_000) return;
        onNew(file);
      } catch { /* file gone between add and stat — skip */ }
    });
    return true;
  }
  stop() { this.watcher?.close(); this.watcher = null; }
}
