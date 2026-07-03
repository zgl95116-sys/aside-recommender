import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ClaimStore } from "./claimStore";
import type { PreferenceClaim } from "./preferenceClaims";

const claim = (id: string): PreferenceClaim => ({
  id, statement: `s-${id}`, polarity: "like", importance: 5, support: [], validFromMs: 1, source: "inferred",
});

describe("ClaimStore", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-claim-")); });

  it("starts empty when the file does not exist yet", () => {
    expect(new ClaimStore(path.join(dir, "c.json")).all()).toEqual([]);
  });

  it("roundtrips saved claims across instances", () => {
    const f = path.join(dir, "c.json");
    new ClaimStore(f).save([claim("a"), claim("b")]);
    expect(new ClaimStore(f).all().map(c => c.id)).toEqual(["a", "b"]);
  });

  it("returns [] on corrupt json rather than throwing", () => {
    const f = path.join(dir, "c.json");
    fs.writeFileSync(f, "{ not json");
    expect(new ClaimStore(f).all()).toEqual([]);
  });
});
