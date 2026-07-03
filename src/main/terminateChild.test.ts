import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { terminateChild } from "./terminateChild";

function waitForExit(child: ReturnType<typeof spawn>): Promise<NodeJS.Signals | null> {
  return new Promise(resolve => child.once("exit", (_code, signal) => resolve(signal)));
}

describe("terminateChild", () => {
  it("terminates a cooperative process with SIGTERM", async () => {
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
    await new Promise(r => child.once("spawn", r));
    terminateChild(child, 2000);
    expect(await waitForExit(child)).toBe("SIGTERM");
  });

  it("escalates to SIGKILL when the process ignores SIGTERM", async () => {
    const child = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"]);
    await new Promise(r => child.once("spawn", r));
    // Give the child a beat to install its SIGTERM handler.
    await new Promise(r => setTimeout(r, 300));
    terminateChild(child, 200);
    expect(await waitForExit(child)).toBe("SIGKILL");
  }, 10_000);
});
