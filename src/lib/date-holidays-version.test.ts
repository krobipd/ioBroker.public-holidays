import { describe, expect, it, vi } from "vitest";
import { floorMajor, newestRunningOn } from "./date-holidays-version";

describe("floorMajor", () => {
  it.each([
    [">=22", 22],
    [">=12.0.0", 12],
    [" >= v26.1 ", 26],
  ])("reads %j", (range, major) => {
    expect(floorMajor(range)).toBe(major);
  });

  it.each(["", "^22", ">=20 <23", "22.x"])("does not guess at %j", range => {
    expect(floorMajor(range)).toBeUndefined();
  });
});

describe("newestRunningOn", () => {
  it("compares the parts of a version as numbers", () => {
    const pick = (...released: string[]): string | undefined => newestRunningOn(released, () => ">=12", 22);
    expect(pick("3.9.0", "3.40.0", "3.10.0")).toBe("3.40.0");
    expect(pick("3.40.2", "3.40.10", "3.40.9")).toBe("3.40.10");
    expect(pick("9.0.0", "10.0.0", "2.50.50")).toBe("10.0.0");
  });

  it("does not count a pre-release", () => {
    expect(newestRunningOn(["4.0.0-beta.1", "3.40.1"], () => ">=12", 22)).toBe("3.40.1");
  });

  it("takes a release that names no Node.js version, and skips one whose range it cannot read", () => {
    const engines: Record<string, string> = { "3.0.0": "^22", "2.0.0": "", "1.0.0": ">=12" };
    expect(newestRunningOn(Object.keys(engines), v => engines[v], 22)).toBe("2.0.0");
  });

  it("names each skipped release and asks for nothing older than the one it takes", () => {
    const engines: Record<string, string> = { "1.0.0": ">=12", "3.0.0": ">=26.0.0", "2.0.0": ">=22" };
    const enginesOf = vi.fn((v: string) => engines[v]);
    const onSkip = vi.fn();
    expect(newestRunningOn(Object.keys(engines), enginesOf, 22, onSkip)).toBe("2.0.0");
    expect(onSkip.mock.calls).toEqual([["3.0.0", ">=26.0.0"]]);
    expect(enginesOf.mock.calls).toEqual([["3.0.0"], ["2.0.0"]]);
  });

  it("returns nothing when no release runs", () => {
    expect(newestRunningOn(["4.0.0"], () => ">=26", 22)).toBeUndefined();
    expect(newestRunningOn([], () => "", 22)).toBeUndefined();
  });
});
