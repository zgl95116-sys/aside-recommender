import { spawn } from "node:child_process";
import path from "node:path";
import { ensureDemoFixture } from "./demo-fixture.mjs";

const fixture = ensureDemoFixture();
const viteNode = path.join(
  process.cwd(),
  "node_modules",
  ".bin",
  process.platform === "win32" ? "vite-node.cmd" : "vite-node",
);

console.log("Running one real recommendation against the demo summary.");
console.log("This requires the configured agent command to be installed and authenticated.");
console.log("");

const child = spawn(viteNode, ["scripts/run-now.ts", "scene-ai-frontier", fixture.summaryFile], {
  stdio: "inherit",
  env: { ...process.env, ...fixture.env },
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
