import { describe, expect, it, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadDotEnv } from "./env";

describe("loadDotEnv", () => {
  afterEach(() => {
    delete process.env.ASIDE_TEST_VALUE;
    delete process.env.ASIDE_EXISTING_VALUE;
  });

  it("loads simple key-value pairs without overriding existing env", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aside-env-"));
    const file = path.join(dir, ".env");
    fs.writeFileSync(file, [
      "# comment",
      "ASIDE_TEST_VALUE=\"hello world\"",
      "ASIDE_EXISTING_VALUE=from-file",
    ].join("\n"));

    process.env.ASIDE_EXISTING_VALUE = "from-env";
    loadDotEnv(file);

    expect(process.env.ASIDE_TEST_VALUE).toBe("hello world");
    expect(process.env.ASIDE_EXISTING_VALUE).toBe("from-env");
  });
});
