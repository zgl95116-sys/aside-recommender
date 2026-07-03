// Persistence for PROFILE preference claims. Unlike LATELY interests (which are
// derived from the feedback stream on demand), claims are distilled by the
// idle-time reflection job and cannot be rebuilt from raw events, so they get
// their own JSON file. Mutation logic lives in preferenceClaims.ts; this is just IO.

import fs from "node:fs";
import { atomicWriteFileSync } from "./atomicWrite";
import path from "node:path";
import type { PreferenceClaim } from "./preferenceClaims";

export class ClaimStore {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, "[]");
  }

  all(): PreferenceClaim[] {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return Array.isArray(parsed) ? (parsed as PreferenceClaim[]) : [];
    } catch {
      return [];
    }
  }

  save(claims: PreferenceClaim[]): void {
    atomicWriteFileSync(this.file, JSON.stringify(claims, null, 2));
  }
}
