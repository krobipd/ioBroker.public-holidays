// K1 — one run a day (schedule mode), no long-running process.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("@iobroker/adapter-core", async () => {
  const { FakeAdapter } = await import("../lib/adapter-fake.js");
  class StubAdapter extends FakeAdapter {}
  return {
    Adapter: StubAdapter,
    I18n: { init: vi.fn(() => Promise.resolve()), getTranslatedObject: (key: string) => ({ en: key }) },
  };
});

import type { FakeAdapter } from "../lib/adapter-fake";
import * as mainModule from "../main";

/**
 * One start of the adapter with one calendar.
 *
 * @returns the adapter after its run
 */
async function start(): Promise<FakeAdapter> {
  const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
  stub.config = { calendars: [{ uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "AT" }] };
  stub.objects.set("system.adapter.public-holidays.0", {
    type: "instance",
    common: { mode: "schedule", schedule: "0 0 * * *" },
    native: {},
  });
  await stub.emit("ready");
  return stub;
}

interface Manifest {
  common: { mode?: string; schedule?: string };
}

describe("K1 one run a day", () => {
  it("K1: the manifest declares schedule mode with a once-a-day schedule", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "io-package.json"), "utf8")) as Manifest;
    expect(manifest.common.mode).toBe("schedule");
    expect(manifest.common.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
  });

  it("K1: a run ends its own process", async () => {
    expect((await start()).stops).toHaveLength(1);
  });
});
