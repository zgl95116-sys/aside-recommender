import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJsonlFile } from "./jsonl";

function tmpFile(content: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aside-jsonl-"));
  const file = path.join(root, "data.jsonl");
  fs.writeFileSync(file, content);
  return file;
}

describe("readJsonlFile", () => {
  it("parses one object per line", () => {
    const file = tmpFile('{"a":1}\n{"a":2}\n');
    expect(readJsonlFile(file)).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it("skips corrupt lines and keeps the rest", () => {
    const file = tmpFile('{"a":1}\n{"a":2,broken\n{"a":3}\n');
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(readJsonlFile(file)).toEqual([{ a: 1 }, { a: 3 }]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("tolerates a truncated final line from an interrupted append", () => {
    const file = tmpFile('{"a":1}\n{"a":2,"b":"tru');
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(readJsonlFile(file)).toEqual([{ a: 1 }]);
    warn.mockRestore();
  });

  it("returns empty array for empty file", () => {
    expect(readJsonlFile(tmpFile(""))).toEqual([]);
  });
});
