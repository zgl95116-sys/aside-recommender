import { ensureDemoFixture } from "./demo-fixture.mjs";

const fixture = ensureDemoFixture();

console.log("Demo fixture ready.");
console.log("");
console.log(`Data dir:      ${fixture.dataDir}`);
console.log(`Summary dir:   ${fixture.summaryDir}`);
console.log(`Profile file:  ${fixture.memorySummaryFile}`);
console.log(`Env file:      ${fixture.envFile}`);
console.log("");
console.log("Try the seeded demo UI:");
console.log("  npm run demo");
console.log("");
console.log("Use the demo settings for normal dev:");
console.log("  cp .env.demo .env");
console.log("  npm run dev");
console.log("");
console.log("Run one real recommendation against the demo summary (requires Codex CLI):");
console.log(`  npm run run:demo`);
