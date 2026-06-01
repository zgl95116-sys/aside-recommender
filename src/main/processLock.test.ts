import { describe, expect, it, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { acquireFileLock, SummaryProcessingLocks } from "./processLock";

describe("process locks", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-locks-"));
  });

  it("blocks a second owner while the lock pid is alive", () => {
    const file = path.join(dir, "runtime.lock");
    const first = acquireFileLock(file, "one");
    expect(first).not.toBeNull();
    expect(acquireFileLock(file, "two")).toBeNull();
    first?.release();
    expect(acquireFileLock(file, "two")).not.toBeNull();
  });

  it("recovers an orphaned lock with a dead pid", () => {
    const file = path.join(dir, "runtime.lock");
    fs.writeFileSync(file, JSON.stringify({
      pid: -1,
      owner: "old",
      acquiredAt: new Date().toISOString(),
    }));
    const lock = acquireFileLock(file, "new");
    expect(lock).not.toBeNull();
    expect(fs.readFileSync(file, "utf8")).toContain("\"owner\":\"new\"");
  });

  it("uses one lock file per summary basename", () => {
    const locks = new SummaryProcessingLocks(path.join(dir, "summary-locks"));
    const first = locks.tryAcquire("/tmp/2026-06-01T10-00-00-demo.md");
    expect(first).not.toBeNull();
    expect(locks.tryAcquire("/other/2026-06-01T10-00-00-demo.md")).toBeNull();
    expect(locks.tryAcquire("/tmp/2026-06-01T10-10-00-demo.md")).not.toBeNull();
  });
});
