// The card runs the build of date-holidays that vite picks for a browser — the `browser` export when the
// package has one (date-holidays 4.x: its time-zone step is Temporal, which not every browser has, measured
// 2026-12-17), else the `import` one. The suite resolves the Node build, so this test loads the browser's
// pick itself and runs it without Temporal: the card's construction must not need it, and must compute
// what the runtime does.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type NodeHolidays from "date-holidays";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("date-holidays", async () => {
  const pkgPath = createRequire(import.meta.url).resolve("date-holidays/package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { exports: Record<string, Record<string, string>> };
  const entry = pkg.exports["."].browser ?? pkg.exports["."].import;
  const browser = (await import(pathToFileURL(join(dirname(pkgPath), entry)).href)) as { default: unknown };
  const node = await vi.importActual<{ default: unknown }>("date-holidays");
  return { default: browser.default, nodeBuild: node.default };
});

describe("the card's date-holidays construction", () => {
  const saved = (globalThis as { Temporal?: unknown }).Temporal;
  beforeEach(() => {
    delete (globalThis as { Temporal?: unknown }).Temporal;
  });
  afterEach(() => {
    if (saved !== undefined) {
      (globalThis as { Temporal?: unknown }).Temporal = saved;
    }
  });

  it("computes in a browser without Temporal exactly what the runtime computes", async () => {
    const { makeScopedHolidays } = await import("./scoped-holidays");
    const { nodeBuild } = (await import("date-holidays")) as unknown as { nodeBuild: typeof NodeHolidays };
    const card = makeScopedHolidays("DE", "BY", "").getHolidays(2027);
    const runtime = new nodeBuild("DE", "BY").getHolidays(2027);
    expect(card.length).toBeGreaterThan(0);
    expect(card).toEqual(runtime);
  });
});
