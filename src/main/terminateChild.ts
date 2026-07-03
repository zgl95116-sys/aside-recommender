import type { ChildProcess } from "node:child_process";

// SIGTERM alone can leave a zombie: the agent may be stuck in a syscall or
// have children that ignore it. Escalate to SIGKILL after a grace period.
export function terminateChild(child: ChildProcess, graceMs = 5000) {
  try { child.kill("SIGTERM"); } catch {}
  if (child.exitCode !== null || child.signalCode !== null) return;
  const timer = setTimeout(() => {
    try { child.kill("SIGKILL"); } catch {}
  }, graceMs);
  timer.unref();
  child.once("exit", () => clearTimeout(timer));
}
