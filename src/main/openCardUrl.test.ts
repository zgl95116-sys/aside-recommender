import { describe, expect, it } from "vitest";
import { resolveCardOpenAction } from "./openCardUrl";

describe("resolveCardOpenAction", () => {
  it("opens https URLs externally", () => {
    expect(resolveCardOpenAction("https://example.com/paper")).toEqual({
      kind: "external",
      target: "https://example.com/paper",
    });
  });

  it("opens http URLs externally", () => {
    expect(resolveCardOpenAction("http://localhost:5173/")).toEqual({
      kind: "external",
      target: "http://localhost:5173/",
    });
  });

  it("reveals file URLs in the file manager instead of executing them", () => {
    expect(resolveCardOpenAction("file:///tmp/aside-demo-checklist.md")).toEqual({
      kind: "reveal",
      target: "/tmp/aside-demo-checklist.md",
    });
  });

  it("rejects other protocols", () => {
    expect(resolveCardOpenAction("ftp://x.com/f")).toEqual({ kind: "none" });
    expect(resolveCardOpenAction("javascript:alert(1)")).toEqual({ kind: "none" });
    expect(resolveCardOpenAction("smb://server/share")).toEqual({ kind: "none" });
  });

  it("rejects malformed URLs", () => {
    expect(resolveCardOpenAction("not a url")).toEqual({ kind: "none" });
    expect(resolveCardOpenAction("")).toEqual({ kind: "none" });
  });

  it("rejects file URLs it cannot convert to a local path", () => {
    expect(resolveCardOpenAction("file://remote-host/share/doc.md")).toEqual({ kind: "none" });
  });
});
