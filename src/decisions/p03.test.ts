// P-03 — the log line names the next holiday's date in the system's date format; next.date stays ISO.
import { describe, expect, it, vi } from "vitest";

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
 * One run on 20 October 2026 with an Austrian calendar: the next holiday is the National Day on 26 October.
 *
 * @param dateFormat the date format of the system settings
 * @returns what the log shows a user and the value of `next.date`
 */
async function run(dateFormat: string): Promise<{ log: string; date: unknown }> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 20, 0, 0, 30));
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    stub.config = { calendars: [{ uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: "AT" }] };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    stub.objects.set("system.config", { type: "config", common: { language: "en", dateFormat }, native: {} });
    await stub.emit("ready");
    return {
      log: stub.lines
        .filter(l => l.level !== "debug" && l.level !== "silly")
        .map(l => l.message)
        .join("\n"),
      date: stub.states.get(`${stub.namespace}.cal-a.next.date`)?.val,
    };
  } finally {
    vi.useRealTimers();
  }
}

describe("P-03 date in the log, ISO in the datapoint", () => {
  it.each([
    ["DD.MM.YYYY", "26.10.2026"],
    ["MM/DD/YYYY", "10/26/2026"],
  ])("P-03: the log line shows the date in the system format %s", async (dateFormat, shown) => {
    const { log } = await run(dateFormat);
    expect(log).toContain(shown);
    expect(log).not.toContain("2026-10-26");
  });

  it("P-03: the next.date datapoint keeps the ISO date", async () => {
    expect((await run("DD.MM.YYYY")).date).toBe("2026-10-26");
  });
});
