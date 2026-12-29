// K3 — the admin card and the adapter compute with the same functions; the preview shows exactly what is published.
// The adapter half: what is published are the days the shared builder gives for the calendar's settings in the system
// language, with their dates and names. The card half (src-admin/src/decisions/k3.test.tsx) holds the preview against the
// same measure.
import { describe, expect, it, vi } from "vitest";
import type * as Shared from "../lib/holiday-shared";

type Build = typeof Shared.buildScopeDays;

type Source = Parameters<Build>[0];
/** A calendar object of the holiday library, as far as this guard uses it. */
type Library = Source & { getLanguages: () => string[]; setLanguages: (languages: string[]) => void };

/**
 * The language the holidays are named in. Luxembourg's data carries it, but speaks French when nobody chooses a language.
 */
const SYSTEM_LANGUAGE = "de";
/** The settings of the calendar, as the shared builder is asked for them. */
const ASKED = { country: "LU", types: ["public", "bank"], excludes: ["05-01"], bridgeDays: true };

/** What the adapter asked the shared builder for, and the days it gives for the settings below in the system language. */
const calls = vi.hoisted(() => [] as { options: Parameters<Build>[2]; measure: ReturnType<Build>["days"] }[]);

vi.mock("../lib/holiday-shared", async importOriginal => {
  const shared = await importOriginal<typeof Shared>();
  const buildScopeDays: Build = (source, year, options) => {
    // The measure is computed on a calendar object of its own, the adapter's stays untouched.
    const own = new (source.constructor as new (country: string) => Library)(ASKED.country);
    own.setLanguages(shared.pickHolidayLanguages(SYSTEM_LANGUAGE, own.getLanguages()));
    const bridgeName = shared.bridgeDayName(SYSTEM_LANGUAGE);
    calls.push({ options, measure: shared.buildScopeDays(own, year, { ...ASKED, bridgeName }).days });
    return shared.buildScopeDays(source, year, options);
  };
  return { ...shared, buildScopeDays };
});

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
 * The guard's precondition: what only shows that it can run, never what the rule says.
 *
 * @param ok whether it holds
 * @param what what is missing otherwise
 */
function need(ok: unknown, what: string): asserts ok {
  if (!ok) {
    throw new Error(`precondition: ${what}`);
  }
}

/**
 * One run on Ascension Day 2026, a Thursday, with a calendar for Luxembourg.
 *
 * @returns the value of a state of the calendar, by its relative id
 */
async function run(): Promise<(rel: string) => unknown> {
  calls.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 4, 14, 0, 0, 30));
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    const calendar = { uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country: ASKED.country };
    const settings = { typePublic: true, typeBank: true, excludeHolidays: ["05-01"], includeBridgeDays: true };
    stub.config = { calendars: [{ ...calendar, ...settings }] };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    stub.objects.set("system.config", { type: "config", common: { language: SYSTEM_LANGUAGE }, native: {} });
    await stub.emit("ready");
    return rel => stub.states.get(`${stub.namespace}.cal-a.${rel}`)?.val;
  } finally {
    vi.useRealTimers();
  }
}

describe("K3 the adapter publishes the day list of the shared builder", () => {
  it("K3: the builder computes with the calendar's settings", async () => {
    await run();
    expect(calls.map(c => c.options)).toContainEqual(expect.objectContaining(ASKED));
  });

  it("K3: every published day has date and name of the builder's day", async () => {
    const value = await run();
    const days = calls.at(-1)?.measure;
    need(
      [...(days?.values() ?? [])].every(day => day.name),
      "every day of the measure has a name",
    );
    for (const [channel, date] of [
      ["yesterday", "2026-05-13"],
      ["today", "2026-05-14"],
      ["tomorrow", "2026-05-15"],
      ["dayAfterTomorrow", "2026-05-16"],
    ]) {
      const day = days?.get(date);
      const published = { isHoliday: value(`${channel}.isHoliday`), name: value(`${channel}.name`) };
      expect(published, date).toMatchObject(day ? { isHoliday: true, name: day.name } : { isHoliday: false });
    }
    // which of the builder's days is the next one is open here
    expect([...(days?.values() ?? [])].map(day => [day.date, day.name])).toContainEqual([
      value("next.date"),
      value("next.name"),
    ]);
  });
});
