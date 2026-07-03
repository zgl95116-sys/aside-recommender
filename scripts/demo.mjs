import { spawn } from "node:child_process";
import { ensureDemoFixture } from "./demo-fixture.mjs";

const fixture = ensureDemoFixture();

console.log("Starting OpenAside with seeded demo data.");
console.log(`Data dir:    ${fixture.dataDir}`);
console.log(`Summary dir: ${fixture.summaryDir}`);
console.log("");
if (fixture.env.ASIDE_DEBUG_WINDOW === "1") {
  console.log("Debug window mode: a framed window with DevTools will open.");
} else {
  console.log("Look for the floating rail near the BOTTOM-RIGHT corner of your screen.");
  console.log("(Framed debug window instead: ASIDE_DEBUG_WINDOW=1 npm run demo)");
}
console.log("Browser-only mock mode: open http://localhost:5173/?mock=1");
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
