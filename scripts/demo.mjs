import { spawn } from "node:child_process";
import { ensureDemoFixture } from "./demo-fixture.mjs";

const fixture = ensureDemoFixture();

console.log("Starting Aside with seeded demo data.");
console.log(`Data dir:    ${fixture.dataDir}`);
console.log(`Summary dir: ${fixture.summaryDir}`);
console.log("");
console.log("Open http://localhost:5173/?mock=1 for browser mock mode, or use the Electron window.");
console.log("Press Ctrl+C to stop.");
console.log("");

const child = spawn("npm", ["run", "dev"], {
  stdio: "inherit",
  env: { ...process.env, ...fixture.env },
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
