// The card runs date-holidays' BROWSER build, whose time-zone step is Temporal — not every browser has
// it. The suite resolves the Node build, so this test loads the browser build itself and runs it
// without Temporal: the card's construction must not need it, and must compute what the runtime does.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type NodeHolidays from "date-holidays";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("date-holidays", async () => {
  const root = dirname(createRequire(import.meta.url).resolve("date-holidays/package.json"));
  const browser = (await import(pathToFileURL(join(root, "src", "browser.js")).href)) as { default: unknown };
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
