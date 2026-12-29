// P-07 — an excluded holiday stays excluded when new data only changes its rule and it is clearly the same one. If that is
// not clear, nothing is guessed, and the adapter reports it in the log.
import { describe, expect, it, vi } from "vitest";

interface Entry {
  name: string;
  rule: string;
  day: string;
  /** A rule the area still lists for the holiday, without a day of its own. */
  old?: string;
}

/** The holidays after a data update, reduced to the cases of the rule. */
const AREAS = vi.hoisted((): Record<string, Entry[]> => ({
  // the rule of Christmas Eve was rewritten, it was "12-24" and still stands beside the new one
  HU: [{ name: "Christmas Eve", rule: "12-24 since 2026", day: "12-24", old: "12-24" }],
  ER: [
    // two holidays stand on the date the excluded one had, it was "01-06"
    { name: "Epiphany", rule: "01-06 and if sunday then next monday", day: "01-06" },
    { name: "Geez Christmas", rule: "01-06 since 2025", day: "01-06" },
    // the same calendar has a holiday that is clearly found again, it was "12-24"
    { name: "Christmas Eve", rule: "12-24 since 2026", day: "12-24" },
    // the next holiday after the day of the run, whichever of the others is excluded
    { name: "Independence Day", rule: "05-24", day: "05-24" },
  ],
}));

// The calendar library with these holidays.
vi.mock("date-holidays", () => {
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
 * @param holidays the holidays the library has for the area
 * @returns the calendar's day and the log
 */
async function run(area: string, day: Date, excludes: string[], holidays = AREAS[area]): Promise<Run> {
  const shipped = AREAS[area];
  AREAS[area] = holidays;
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
    AREAS[area] = shipped;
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

/**
 * A log line without what only names a holiday: its name, its id and its date.
 *
 * @param line the line
 * @returns what the line says of whichever holiday
 */
function shape(line: string): string {
  const names = Object.values(AREAS)
    .flat()
    .flatMap(({ name, rule }) => [name, rule, rule.replace(/\s+/g, "_")])
    .sort((a, b) => b.length - a.length);
  return names.reduce((text, name) => text.replaceAll(name, "#"), line).replace(/\d+([-./])\d+(\1\d+)?/g, "#");
}

describe("P-07 an excluded holiday under new data", () => {
  it.each(["HU", "ER"])(
    "P-07: only the rule changed and the holiday is clearly the same — it stays excluded (%s)",
    async area => {
      const day = new Date(2026, 11, 24, 0, 0, 30);
      need((await run(area, day, [])).today.isHoliday === true, "the day is a holiday without the exclusion");
      expect((await run(area, day, ["12-24"])).today.isHoliday).toBe(false);
    },
  );

  it("P-07: not clear, two holidays of the calendar fit — nothing is guessed", async () => {
    const day = new Date(2026, 0, 6);
    const plain = await run("ER", day, []);
    need(plain.today.isHoliday === true, "the day is a holiday without the exclusion");
    expect((await run("ER", day, ["01-06"])).today).toEqual(plain.today);
  });

  it("P-07: not clear — the log reports it", async () => {
    // A day on which no exclusion changes what the calendar shows: no holiday around it, the same one next in every run.
    const day = new Date(2026, 2, 1);
    // The same calendar with only one holiday on the date of the excluded one, so the same exclusion is clear.
    const single = AREAS.ER.map(h => (h.name === "Geez Christmas" ? { ...h, rule: "01-07", day: "01-07" } : h));
    // What it logs when nothing is unclear — the same or another excluded holiday clearly found again, or none excluded —
    // is no report of the unclear case, whichever holiday it names. Other lines are free there.
    const clear = [
      ...(await run("ER", day, ["01-06"], single)).log,
      ...(await run("ER", day, ["12-24"])).log,
      ...(await run("ER", day, [])).log,
    ].map(shape);
    const unclear = (await run("ER", day, ["01-06"])).log.map(shape);
    expect(unclear.filter(line => !clear.includes(line))).not.toEqual([]);
  });
});
