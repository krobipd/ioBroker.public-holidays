// P-07 — an excluded holiday stays excluded when new data only changes its rule and it is clearly the same one. If that is
// not clear, nothing is guessed, and the adapter reports it in the log.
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
  const AREAS: Record<string, Entry[]> = {
    // the rule of Christmas Eve was rewritten, it was "12-24" and still stands beside the new one
    HU: [{ name: "Christmas Eve", rule: "12-24 since 2026", day: "12-24", old: "12-24" }],
    // two holidays stand on the date the excluded one had, it was "01-06"
    ER: [
      { name: "Epiphany", rule: "01-06 and if sunday then next monday", day: "01-06" },
      { name: "Geez Christmas", rule: "01-06 since 2025", day: "01-06" },
    ],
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
    expect((await run("HU", day, ["12-24"])).today.isHoliday).toBe(false);
  });

  it("P-07: not clear, two holidays of the calendar fit — nothing is guessed, and the log reports it", async () => {
    const day = new Date(2026, 0, 6);
    const plain = await run("ER", day, []);
    need(plain.today.isHoliday === true, "the day is a holiday without the exclusion");
    const { today, log } = await run("ER", day, ["01-06"]);
    expect(today).toEqual(plain.today);
    // The id as a word of its own: it also stands in the date of the next holiday.
    expect(log.join("\n")).toMatch(/(?<![\w-])01-06(?![\w-])/);
  });
});
