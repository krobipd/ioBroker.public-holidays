// K3 — the admin card and the adapter compute with the same functions; the preview shows exactly what is published.
// The adapter half: what is published are the days the shared builder gives for each calendar's settings in the system
// language (P-06), with their dates and names. The card half (src-admin/src/decisions/k3.test.tsx) holds the previews of
// the same two calendars against the same measure.
import { describe, expect, it, vi } from "vitest";
import type * as Shared from "../lib/holiday-shared";

type Build = typeof Shared.buildScopeDays;
type Days = ReturnType<Build>["days"];

/** The language of the system. Switzerland's holidays have their own names in it, Germany's data does not carry it. */
const SYSTEM_LANGUAGE = "fr";
/** Two calendars: their location and settings, and the same settings as the shared builder is asked for them. */
const CALENDARS = [
  {
    id: "luzern",
    area: { country: "CH", state: "LU", region: "" },
    settings: { typePublic: true, typeObservance: true, excludeHolidays: ["08-01"], includeBridgeDays: true },
    asked: { country: "CH", types: ["public", "observance"], excludes: ["08-01"], bridgeDays: true },
  },
  {
    id: "augsburg",
    area: { country: "DE", state: "BY", region: "A" },
    settings: { typePublic: true, typeBank: true, excludeHolidays: [], includeBridgeDays: true },
    asked: { country: "DE", types: ["public", "bank"], excludes: [], bridgeDays: true },
  },
];
type Calendar = (typeof CALENDARS)[number];

/** What the adapter asked the shared builder for, and what it gives for a calendar's settings in the same year. */
const calls = vi.hoisted(() => [] as { options: Parameters<Build>[2]; measure: (calendar: Calendar) => Days }[]);

vi.mock("../lib/holiday-shared", async importOriginal => {
  const shared = await importOriginal<typeof Shared>();
  const buildScopeDays: Build = (source, year, options) => {
    // The measure is computed on a calendar object of its own, the adapter's stays untouched.
    const Library = source.constructor as new (country: string, state: string, region: string) => typeof source;
    const measure = ({ area, asked }: Calendar): Days =>
      shared.buildScopeDays(new Library(area.country, area.state, area.region), year, {
        ...asked,
        systemLanguage: SYSTEM_LANGUAGE,
      }).days;
    calls.push({ options, measure });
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
 * One run of the adapter with both calendars.
 *
 * @param today the day of the run
 * @returns the value of a state, by calendar and id relative to it
 */
async function run(today: string): Promise<(calendar: Calendar, rel: string) => unknown> {
  calls.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${today}T00:00:30`));
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    stub.config = {
      calendars: CALENDARS.map(({ id, area, settings }) => ({
        uid: `u-${id}`,
        id,
        idAuto: false,
        name: id,
        nameAuto: false,
        ...area,
        ...settings,
      })),
    };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    stub.objects.set("system.config", { type: "config", common: { language: SYSTEM_LANGUAGE }, native: {} });
    await stub.emit("ready");
    return (calendar, rel) => stub.states.get(`${stub.namespace}.${calendar.id}.${rel}`)?.val;
  } finally {
    vi.useRealTimers();
  }
}

/**
 * The days on which the adapter runs, each with the days from yesterday to the day after tomorrow: Corpus Christi, a
 * Thursday with its bridge day after it in both calendars, and the holiday that only the city of Augsburg has.
 */
const AROUND = {
  "2026-06-04": ["2026-06-03", "2026-06-04", "2026-06-05", "2026-06-06"],
  "2026-08-08": ["2026-08-07", "2026-08-08", "2026-08-09", "2026-08-10"],
};
const CHANNELS = ["yesterday", "today", "tomorrow", "dayAfterTomorrow"];
const CASES = (Object.keys(AROUND) as (keyof typeof AROUND)[]).flatMap(today =>
  CALENDARS.map(calendar => ({ today, calendar, id: calendar.id })),
);

describe("K3 the adapter publishes the day list of the shared builder", () => {
  it.each(CALENDARS)("K3: the builder computes with the calendar's settings ($id)", async ({ asked }) => {
    await run("2026-06-04");
    expect(calls.map(c => c.options)).toContainEqual(expect.objectContaining(asked));
  });

  it.each(CASES)(
    "K3: every published day has date and name of the builder's day ($id, $today)",
    async ({ today, calendar }) => {
      const value = await run(today);
      const days: Days = new Map(calls.flatMap(c => [...c.measure(calendar)]));
      need(
        [...days.values()].every(day => day.name),
        "every day of the measure has a name",
      );
      AROUND[today].forEach((date, i) => {
        const day = days.get(date);
        const published = {
          isHoliday: value(calendar, `${CHANNELS[i]}.isHoliday`),
          name: value(calendar, `${CHANNELS[i]}.name`),
        };
        expect(published, date).toMatchObject(day ? { isHoliday: true, name: day.name } : { isHoliday: false });
      });
      // which of the builder's days is the next one is open here
      expect([...days.values()].map(day => [day.date, day.name])).toContainEqual([
        value(calendar, "next.date"),
        value(calendar, "next.name"),
      ]);
    },
  );
});
