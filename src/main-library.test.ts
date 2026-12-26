/**
 * Runs of the adapter on a made-up calendar library: what an exclude does after a data update when another area
 * of the country is involved, and what the log says about an area the library cannot compute — cases the data
 * of the installed date-holidays need not contain.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("date-holidays", () => {
  interface Entry {
    name: string;
    rule: string;
    day: string;
  }
  const ANNIVERSARY = "if tuesday,wednesday,thursday then previous monday if friday,saturday,sunday then next monday";
  const JUNETEENTH = {
    name: "Juneteenth",
    rule: "06-19 if sunday then next monday if saturday then previous friday",
    day: "06-19",
  };
  const NEW_YEAR = { name: "New Year", rule: "01-01", day: "01-01" };
  // Like the real library, a key in mixed case (`Timaru`, `Westland`, `Xy`) loads nothing of its own, and a state or
  // region it does not know gets the holidays of the broader area.
  const AREAS: Record<string, Entry[]> = {
    // "06-19" is the rule of another holiday in Texas
    US: [JUNETEENTH],
    "US/TX": [{ name: "Emancipation Day", rule: "06-19", day: "06-19" }, JUNETEENTH],
    // "09-24" is the rule of another holiday, which only one region has
    ES: [],
    "ES/CT": [],
    "ES/CT/B": [{ name: "La Mercè", rule: "09-24", day: "09-24" }],
    "ES/MD": [{ name: "Local day", rule: "09-24 since 2020", day: "09-24" }],
    AU: [],
    // Victoria had the date of South Australia until the update
    "AU/VIC": [{ name: "Labour Day", rule: "2nd monday in March", day: "03-09" }],
    "AU/SA": [{ name: "Labour Day", rule: "1st monday in October", day: "10-05" }],
    NZ: [NEW_YEAR],
    // Buller had the date of West Coast until the update
    "NZ/WTC": [{ name: "Provincial anniversary day", rule: `12-01 ${ANNIVERSARY}`, day: "11-30" }],
    "NZ/WTC/BULLER": [{ name: "Provincial anniversary day", rule: `02-01 ${ANNIVERSARY}`, day: "02-02" }],
    "NZ/CAN": [NEW_YEAR],
    "NZ/CAN/CHC": [NEW_YEAR],
    "NZ/CAN/Timaru": [NEW_YEAR],
    "NZ/Westland": [NEW_YEAR],
    Xy: [],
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
      const path = area.filter(Boolean);
      while (path.length > 1 && !(path.join("/") in AREAS)) {
        path.pop();
      }
      this.entries = AREAS[path.join("/")] ?? [];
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
      return this.entries.map(({ rule }) => ({ rule }));
    }
    getHolidays(year: number): object[] {
      return this.entries.map(({ name, rule, day }) => {
        const start = new Date(`${year}-${day}T00:00:00`);
        const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
        return { name, rule, type: "public", date: `${year}-${day} 00:00:00`, start, end };
      });
    }
  }
  return { default: Holidays };
});

vi.mock("@iobroker/adapter-core", async () => {
  const { FakeAdapter } = await import("./lib/adapter-fake.js");
  return {
    Adapter: FakeAdapter,
    I18n: { init: vi.fn(() => Promise.resolve()), getTranslatedObject: (key: string) => ({ en: key }) },
  };
});

import type { FakeAdapter } from "./lib/adapter-fake";
import * as mainModule from "./main";

interface Run {
  /** What the calendar publishes for the day of the run. */
  today: { name: unknown; isHoliday: unknown };
  /** The warnings and errors of the run. */
  problems: string[];
}

/**
 * One run of the adapter with one calendar.
 *
 * @param area the calendar's country, state and region
 * @param day the day the adapter runs on
 * @param excludes the stored ids of the excluded holidays
 * @returns the calendar's day and what the log warns about
 */
async function run(area: string, day: Date, excludes: string[] = []): Promise<Run> {
  const [country, state = "", region = ""] = area.split("/");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(day);
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    const calendar = { uid: "a1", id: "cal-a", name: "cal-a", nameAuto: false, country, state, region };
    stub.config = { calendars: [{ ...calendar, typePublic: true, excludeHolidays: excludes }] };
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
      problems: stub.lines.filter(l => l.level === "warn" || l.level === "error").map(l => l.message),
    };
  } finally {
    vi.useRealTimers();
  }
}

describe("an exclude after a data update, when another area of the country is involved", () => {
  it.each([
    ["the old rule is another holiday's elsewhere in the country", "US", new Date(2026, 5, 19), "06-19"],
    ["the old rule is another holiday's in one region only", "ES/MD", new Date(2026, 8, 24), "09-24"],
    ["the holiday moved to another date in its state", "AU/VIC", new Date(2026, 2, 9), "1st_monday_in_october"],
    [
      "the holiday moved to another date in its region (Buller)",
      "NZ/WTC/BULLER",
      new Date(2026, 1, 2),
      "12-01_if_tuesdaywednesdaythursday_then_previous_monday_if_fridaysaturdaysunday_then_next_monday",
    ],
  ])("the holiday stays and the log reports the exclude: %s", async (_why, area, day, id) => {
    const plain = await run(area, day);
    expect(plain.today.isHoliday).toBe(true);
    expect(plain.problems).toEqual([]);
    const { today, problems } = await run(area, day, [id]);
    expect(today).toEqual(plain.today);
    expect(problems).toEqual([expect.stringMatching(new RegExp(`: ${id}$`))]);
  });
});

describe("an area the library cannot compute", () => {
  const day = new Date(2026, 5, 10);

  it.each([
    ["region", "NZ/CAN/Timaru", "Timaru"],
    ["state", "NZ/Westland", "Westland"],
    ["country", "Xy", "Xy"],
  ])("one warning names the library and the %s", async (_level, area, key) => {
    expect((await run(area, day)).problems).toEqual([
      expect.stringContaining(`date-holidays cannot load '${key}' (library defect)`),
    ]);
  });

  it.each([
    ["region", "NZ/CAN/Timaru", "NZ/CAN/Nowhere"],
    ["state", "NZ/Westland", "NZ/Nowhere"],
    ["country", "Xy", "Qq"],
  ])("a %s that does not exist gets another warning", async (_level, area, unknown) => {
    const warnings = async (of: string): Promise<string[]> =>
      (await run(of, day)).problems.map(line => line.replaceAll(of.split("/").pop() ?? "", ""));
    const [uncomputable, missing] = [await warnings(area), await warnings(unknown)];
    expect(missing).toHaveLength(1);
    expect(uncomputable).not.toEqual(missing);
  });

  it("no warning for an area it computes", async () => {
    expect((await run("NZ/CAN/CHC", day)).problems).toEqual([]);
  });
});
