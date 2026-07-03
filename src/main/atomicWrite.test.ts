import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { atomicWriteFileSync } from "./atomicWrite";

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "aside-atomic-"));
}

describe("atomicWriteFileSync", () => {
  it("writes content to a new file", () => {
    const file = path.join(tmpDir(), "a.json");
    atomicWriteFileSync(file, "hello");
    expect(fs.readFileSync(file, "utf8")).toBe("hello");
  });

  it("replaces existing content", () => {
    const file = path.join(tmpDir(), "a.json");
    fs.writeFileSync(file, "old");
    atomicWriteFileSync(file, "new");
    expect(fs.readFileSync(file, "utf8")).toBe("new");
  });

  it("leaves no temp files behind", () => {
    const dir = tmpDir();
    const file = path.join(dir, "a.json");
    atomicWriteFileSync(file, "x");
    expect(fs.readdirSync(dir)).toEqual(["a.json"]);
  });
});
