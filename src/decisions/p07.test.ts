// P-07 — an excluded holiday stays excluded when new data only changes its rule and it is clearly the same one. If that is
// not clear, nothing is guessed, and the adapter reports it in the log.
// (That the card shows the same: src-admin/src/decisions/p07.test.tsx.)
import { describe, expect, it, vi } from "vitest";

// The calendar library after a data update, reduced to the cases of the rule.
vi.mock("date-holidays", () => {
  interface Entry {
    name: string;
    rule: string;
    day: string;
    /** A rule the area still lists for the holiday, without a day of its own. */
    old?: string;
  }
  const ANNIVERSARY = "if tuesday,wednesday,thursday then previous monday if friday,saturday,sunday then next monday";
  const SHOW_DAY = { name: "Christchurch Show Day", rule: "friday after 2nd tuesday in November", day: "11-13" };
  const JUNETEENTH = {
    name: "Juneteenth",
    rule: "06-19 if sunday then next monday if saturday then previous friday",
    day: "06-19",
  };
  const AREAS: Record<string, Entry[]> = {
    // the rule of Christmas Eve was rewritten, it was "12-24" and still stands beside the new one
    HU: [{ name: "Christmas Eve", rule: "12-24 since 2026", day: "12-24", old: "12-24" }],
    // "06-19" is the rule of another holiday in Texas
    US: [JUNETEENTH],
    "US/TX": [{ name: "Emancipation Day", rule: "06-19", day: "06-19" }, JUNETEENTH],
    // two holidays stand on the date the excluded one had, it was "01-06"
    ER: [
      { name: "Epiphany", rule: "01-06 and if sunday then next monday", day: "01-06" },
      { name: "Geez Christmas", rule: "01-06 since 2025", day: "01-06" },
    ],
    // "09-24" is the rule of another holiday, which only one region has
    ES: [],
    "ES/CT": [],
    "ES/CT/B": [{ name: "La Mercè", rule: "09-24", day: "09-24" }],
    "ES/MD": [{ name: "Local day", rule: "09-24 since 2020", day: "09-24" }],
    // the day itself; what was excluded is only the Monday it moves to
    KE: [{ name: "Christmas Day", rule: "12-25", day: "12-25" }],
    AU: [],
    // Victoria had the date of South Australia until the update
    "AU/VIC": [{ name: "Labour Day", rule: "2nd monday in March", day: "03-09" }],
    "AU/SA": [{ name: "Labour Day", rule: "1st monday in October", day: "10-05" }],
    NZ: [],
    // Buller had the date of West Coast until the update
    "NZ/WTC": [{ name: "Provincial anniversary day", rule: `12-01 ${ANNIVERSARY}`, day: "11-30" }],
    "NZ/WTC/Buller": [{ name: "Provincial anniversary day", rule: `02-01 ${ANNIVERSARY}`, day: "02-02" }],
    // Timaru had the show day of Canterbury until the update
    "NZ/CAN": [SHOW_DAY],
    "NZ/CAN/Timaru": [{ name: "Provincial anniversary day", rule: "4th monday in September", day: "09-28" }],
  };
  const below = (path: string): Record<string, string> => {
    const codes = Object.keys(AREAS)
      .filter(area => area.startsWith(path) && !area.slice(path.length).includes("/"))
      .map(area => area.slice(path.length));
    return Object.fromEntries(codes.map(code => [code, code]));
  };
  class Holidays {
    private readonly entries: Entry[];
    constructor(...area: (string | undefined)[]) {
      this.entries = AREAS[area.filter(Boolean).join("/")] ?? [];
    }
    getCountries(): Record<string, string> {
      return below("");
    }
    getStates(country: string): Record<string, string> {
      return below(`${country}/`);
    }
    getRegions(country: string, state: string): Record<string, string> {
      return below(`${country}/${state}/`);
    }
    getLanguages(): string[] {
      return ["en"];
    }
    setLanguages(): void {}
    getTimezones(): string[] {
      return [];
    }
    getRules(): object[] {
      return this.entries.flatMap(({ rule, old }) => (old ? [{ rule: old }, { rule }] : [{ rule }]));
    }
    getHolidays(year: number): object[] {
      return this.entries.map(({ name, rule, day }) => ({
        name,
        rule,
        type: "public",
        date: `${year}-${day} 00:00:00`,
        start: new Date(`${year}-${day}T00:00:00`),
        end: new Date(new Date(`${year}-${day}T00:00:00`).getTime() + 24 * 60 * 60 * 1000),
      }));
    }
  }
  return { default: Holidays };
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

interface Run {
  /** What the calendar publishes for the day of the run. */
  today: { name: unknown; isHoliday: unknown };
  /** The log lines a user sees. */
  log: string[];
}

/**
 * One run of the adapter with one calendar.
 *
 * @param area the calendar's country, state and region
 * @param day the day the adapter runs on
 * @param excludes the stored ids of the excluded holidays
 * @returns the calendar's day and the log
 */
async function run(area: string, day: Date, excludes: string[]): Promise<Run> {
  const [country, state = "", region = ""] = area.split("/");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(day);
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    const calendar = { uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country, state, region };
    stub.config = { calendars: [{ ...calendar, excludeHolidays: excludes }] };
    stub.objects.set("system.adapter.public-holidays.0", {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: {},
    });
    stub.objects.set("system.config", { type: "config", common: { language: "en" }, native: {} });
    await stub.emit("ready");
    const value = (field: string): unknown => stub.states.get(`${stub.namespace}.cal-a.today.${field}`)?.val;
    return {
      today: { name: value("name"), isHoliday: value("isHoliday") },
      log: stub.lines.filter(l => l.level !== "debug" && l.level !== "silly").map(l => l.message),
    };
  } finally {
    vi.useRealTimers();
  }
}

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

describe("P-07 an excluded holiday under new data", () => {
  it("P-07: only the rule changed and the holiday is clearly the same — it stays excluded", async () => {
    const day = new Date(2026, 11, 24, 0, 0, 30);
    need((await run("HU", day, [])).today.isHoliday === true, "the day is a holiday without the exclusion");
    const { today, log } = await run("HU", day, ["12-24"]);
    expect(today.isHoliday).toBe(false);
    // it acts, so there is nothing to report
    expect(log.join("\n")).not.toMatch(/(?<![\w-])12-24(?![\w-])/);
  });

  it.each([
    ["the old rule is another holiday's elsewhere in the country", "US", new Date(2026, 5, 19), "06-19"],
    ["the old rule is another holiday's in one region only", "ES/MD", new Date(2026, 8, 24), "09-24"],
    ["no area of the country has the rule any more", "US", new Date(2026, 5, 19), "03-01"],
    [
      "only the day it moves to was excluded, not the day itself",
      "KE",
      new Date(2026, 11, 25),
      "12-25_if_sunday_then_next_monday",
    ],
    ["two holidays stand on the date", "ER", new Date(2026, 0, 6), "01-06"],
    ["the holiday moved to another date in its state", "AU/VIC", new Date(2026, 2, 9), "1st_monday_in_october"],
    [
      "the holiday moved to another date in its region (Buller)",
      "NZ/WTC/Buller",
      new Date(2026, 1, 2),
      "12-01_if_tuesdaywednesdaythursday_then_previous_monday_if_fridaysaturdaysunday_then_next_monday",
    ],
    [
      "the region lost the holiday, its state still has it (Timaru)",
      "NZ/CAN/Timaru",
      new Date(2026, 8, 28),
      "friday_after_2nd_tuesday_in_november",
    ],
  ])("P-07: not clear — nothing is guessed, and the log reports it: %s", async (_why, area, day, id) => {
    const plain = await run(area, day, []);
    need(plain.today.isHoliday === true, "the day is a holiday without the exclusion");
    const { today, log } = await run(area, day, [id]);
    expect(today).toEqual(plain.today);
    // The id as a word of its own: "06-19" also stands in the date of the next holiday.
    expect(log.join("\n")).toMatch(new RegExp(`(?<![\\w-])${id}(?![\\w-])`));
  });
});
