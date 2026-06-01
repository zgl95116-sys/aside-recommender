import fs from "node:fs";
import path from "node:path";

type LockInfo = {
  pid: number;
  owner: string;
  acquiredAt: string;
};

export type LockHandle = {
  file: string;
  release: () => void;
};

function readLock(file: string): LockInfo | null {
  try {
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.pid !== "number") return null;
    if (typeof parsed.owner !== "string") return null;
    if (typeof parsed.acquiredAt !== "string") return null;
    return parsed as LockInfo;
  } catch {
    return null;
  }
}

function pidIsAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === "EPERM";
  }
}

function lockLooksFresh(info: LockInfo): boolean {
  return pidIsAlive(info.pid);
}

function writeNewLock(file: string, owner: string, now: Date): LockHandle | null {
  const info: LockInfo = { pid: process.pid, owner, acquiredAt: now.toISOString() };
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "wx");
    fs.writeFileSync(fd, `${JSON.stringify(info)}\n`);
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }

  return {
    file,
    release: () => {
      const current = readLock(file);
      if (!current) return;
      if (current.pid !== info.pid || current.owner !== info.owner || current.acquiredAt !== info.acquiredAt) return;
      try { fs.unlinkSync(file); } catch {}
    },
  };
}

export function acquireFileLock(file: string, owner: string, now = new Date()): LockHandle | null {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) {
    const existing = readLock(file);
    if (existing && lockLooksFresh(existing)) return null;
    try { fs.unlinkSync(file); } catch {}
  }
  return writeNewLock(file, owner, now);
}

function safeLockName(input: string): string {
  return path.basename(input).replace(/[^a-zA-Z0-9._-]/g, "_");
}

export class SummaryProcessingLocks {
  constructor(private dir: string) {}

  tryAcquire(summaryFile: string, now = new Date()): LockHandle | null {
    const file = path.join(this.dir, `${safeLockName(summaryFile)}.lock`);
    return acquireFileLock(file, `summary:${path.basename(summaryFile)}`, now);
  }
}
