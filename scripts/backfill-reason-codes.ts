// One-off: backfill structured reasonCode onto historical disliked feedback by
// classifying the free-text reason with the agent. Safe by default.
//
//   npm run backfill:reasons            # DRY-RUN — prints how each would be classified
//   npm run backfill:reasons -- --write # apply (backs up feedback.jsonl first)
//
// Never overwrites a user-picked reasonCode; never touches entries with no text.

import fs from "node:fs";
import { loadDotEnv } from "../src/main/env";
import { runCodex } from "../src/main/recommender";
import { inferReasonCode } from "../src/main/inferReasonCode";
import { needsBackfill, withInferredCode } from "../src/main/backfillReasons";
import { feedbackPath } from "../src/main/paths";
import type { Feedback } from "../src/shared/types";

loadDotEnv();

const write = process.argv.includes("--write");
const file = feedbackPath();
if (!fs.existsSync(file)) {
  console.error(`no feedback file at ${file}`);
  process.exit(1);
}

const items = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l) as Feedback);
const targetCount = items.filter(needsBackfill).length;
console.log(`feedback entries: ${items.length}; backfill targets: ${targetCount}; mode: ${write ? "WRITE" : "DRY-RUN"}\n`);
if (targetCount === 0) {
  console.log("nothing to backfill.");
  process.exit(0);
}

let classified = 0;
const out: Feedback[] = [];
for (const f of items) {
  if (!needsBackfill(f)) { out.push(f); continue; }
  const code = await inferReasonCode({
    reason: f.reason ?? "", cardTitle: f.cardSnapshot.title, runAgent: runCodex,
  });
  if (code) {
    classified++;
    console.log(`  [${code}]  ${f.cardSnapshot.title}  ::  ${f.reason}`);
    out.push(withInferredCode(f, code));
  } else {
    console.log(`  [none ]  ${f.cardSnapshot.title}  ::  ${f.reason}`);
    out.push(f);
  }
}
console.log(`\nclassified ${classified}/${targetCount}.`);

if (!write) {
  console.log("DRY-RUN — no file written. Re-run with --write to apply.");
  process.exit(0);
}

const backup = `${file}.bak-${Date.now()}`;
fs.copyFileSync(file, backup);
fs.writeFileSync(file, out.map(o => JSON.stringify(o)).join("\n") + "\n");
console.log(`backup written: ${backup}`);
console.log(`updated: ${file}`);
