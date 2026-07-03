import { describe, it, expect } from "vitest";
import { activeClaims, invalidate, supersede, type PreferenceClaim } from "./preferenceClaims";

const T0 = 1_700_000_000_000;

function claim(id: string, over: Partial<PreferenceClaim> = {}): PreferenceClaim {
  return {
    id, statement: `s-${id}`, polarity: "like", importance: 5, support: [],
    validFromMs: T0, source: "inferred", ...over,
  };
}

describe("activeClaims", () => {
  it("includes a claim valid at now", () => {
    expect(activeClaims([claim("a")], T0 + 1000).map(c => c.id)).toEqual(["a"]);
  });

  it("excludes a claim after its invalidAt", () => {
    expect(activeClaims([claim("a", { invalidAtMs: T0 + 500 })], T0 + 1000)).toEqual([]);
  });

  it("still includes an invalidated claim before its invalidAt (point-in-time truth)", () => {
    expect(activeClaims([claim("a", { invalidAtMs: T0 + 1000 })], T0 + 500).map(c => c.id)).toEqual(["a"]);
  });

  it("excludes a claim not yet valid", () => {
    expect(activeClaims([claim("a", { validFromMs: T0 + 1000 })], T0)).toEqual([]);
  });
});

describe("invalidate", () => {
  it("stamps invalidAt without deleting, leaving other claims untouched", () => {
    const out = invalidate([claim("a"), claim("b")], "a", T0 + 1000);
    expect(out.length).toBe(2);
    expect(out.find(c => c.id === "a")!.invalidAtMs).toBe(T0 + 1000);
    expect(out.find(c => c.id === "b")!.invalidAtMs).toBeUndefined();
  });

  it("does not mutate the input", () => {
    const input = [claim("a")];
    invalidate(input, "a", T0 + 1000);
    expect(input[0].invalidAtMs).toBeUndefined();
  });
});

describe("supersede", () => {
  it("invalidates the old claim and appends the new one valid from now", () => {
    const out = supersede(
      [claim("old", { polarity: "like" })], "old",
      claim("new", { polarity: "dislike", validFromMs: 0 }), T0 + 1000,
    );
    expect(out.find(c => c.id === "old")!.invalidAtMs).toBe(T0 + 1000);
    const nu = out.find(c => c.id === "new")!;
    expect(nu.validFromMs).toBe(T0 + 1000);
    expect(nu.invalidAtMs).toBeUndefined();
    expect(activeClaims(out, T0 + 2000).map(c => c.id)).toEqual(["new"]); // only the new one is live
  });
});
