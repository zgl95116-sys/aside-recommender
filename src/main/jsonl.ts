import fs from "node:fs";

// One corrupt line (interrupted append, manual edit, disk trouble) must not
// make the whole store unreadable — skip it and keep the rest.
export function readJsonlFile<T>(file: string): T[] {
  const raw = fs.readFileSync(file, "utf8");
  const out: T[] = [];
  let skipped = 0;
  for (const line of raw.split("\n")) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line) as T);
    } catch {
      skipped++;
    }
  }
  if (skipped > 0) console.warn(`[jsonl] skipped ${skipped} corrupt line(s) in ${file}`);
  return out;
}
