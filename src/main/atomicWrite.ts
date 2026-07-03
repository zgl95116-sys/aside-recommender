import fs from "node:fs";
import path from "node:path";

// A plain writeFileSync truncates first; a crash mid-write destroys the old
// content too. Write a sibling temp file and rename it over the target so
// readers only ever see the old or the new version.
export function atomicWriteFileSync(file: string, content: string) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, content);
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}
