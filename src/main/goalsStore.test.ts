import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GoalsStore } from "./goalsStore";

describe("GoalsStore", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-goals-")); });

  it("returns empty string when file missing", () => {
    const store = new GoalsStore(path.join(dir, "goals.md"));
    expect(store.read()).toBe("");
  });
  it("write then read round-trips", () => {
    const file = path.join(dir, "goals.md");
    const store = new GoalsStore(file);
    store.write("focus: proactive-agent");
    expect(fs.readFileSync(file, "utf8")).toBe("focus: proactive-agent");
    expect(store.read()).toBe("focus: proactive-agent");
  });
});
