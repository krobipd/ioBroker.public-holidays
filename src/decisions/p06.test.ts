// P-06 — holidays carry, in the system language, the names usual in the country when the calendar library knows them,
// for example "Christtag" in Austria.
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
 * The name the adapter publishes for a day.
 *
 * @param country the calendar's country
 * @param language the system language
 * @param day the day the adapter runs on
 * @param channel the channel the name is read from
 * @returns the value of its `name`
 */
async function nameOn(country: string, language: string, day: Date, channel = "today"): Promise<unknown> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(day);
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    stub.config = { calendars: [{ uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country }] };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    stub.objects.set("system.config", { type: "config", common: { language }, native: {} });
    await stub.emit("ready");
    return stub.states.get(`${stub.namespace}.cal-a.${channel}.name`)?.val;
  } finally {
    vi.useRealTimers();
  }
}

const CHRISTMAS = new Date(2026, 11, 25, 0, 0, 30);
const FIRST_MONDAY_OF_SEPTEMBER = new Date(2026, 8, 7, 0, 0, 30);
/** The United States have no holiday of any type between this day and the first Monday of September. */
const END_OF_AUGUST = new Date(2026, 7, 31, 0, 0, 30);
const BELGIAN_NATIONAL_DAY = new Date(2026, 6, 21, 0, 0, 30);

describe("P-06 the names usual in the country", () => {
  it('P-06: in Austria 25 December is "Christtag"', async () => {
    expect(await nameOn("AT", "de", CHRISTMAS)).toBe("Christtag");
  });

  it("P-06: another country's own names count the same way", async () => {
    expect(await nameOn("US", "en", FIRST_MONDAY_OF_SEPTEMBER)).toBe("Labor Day");
  });

  it("P-06: the next holiday carries the country's own name, too", async () => {
    expect(await nameOn("US", "en", END_OF_AUGUST, "next")).toBe("Labor Day");
  });

  it.each([
    ["fr", "Fête nationale"],
    ["nl", "Nationale feestdag"],
  ])(
    "P-06: a country with several languages: the name is the one in the system language %s",
    async (language, name) => {
      expect(await nameOn("BE", language, BELGIAN_NATIONAL_DAY)).toBe(name);
    },
  );
});
