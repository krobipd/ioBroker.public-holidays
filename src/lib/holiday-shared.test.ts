import { describe, expect, it } from "vitest";
import Holidays from "date-holidays";
import { compute, makeConfig } from "../../test/helpers";
import {
  beats,
  bridgeDayName,
  BRIDGE_DAY_NAMES,
  buildScopeDays,
  countryNamer,
  daysBetween,
  enabledTypeKeys,
  HOLIDAY_TYPES,
  isLoadableScopeKey,
  isSubstituteId,
  publishedDays,
  readStringArray,
  readTrimmed,
  sameCode,
  shiftKey,
  SUPPORTED_LANGS,
  toDateKey,
  toHolidayId,
  typeRank,
  listDamage,
  takenIds,
  hasOwnId,
  OLD_ROOT_CHANNELS,
  uniqueCalendarId,
} from "./holiday-shared";

// ─── the collision rule (audit finding F6) ──────────────────────────────────

describe("beats — which holiday survives a shared date", () => {
  it("prefers the higher-priority type", () => {
    expect(beats({ type: "public", id: "zzz" }, { type: "bank", id: "aaa" })).toBe(true);
    expect(beats({ type: "bank", id: "aaa" }, { type: "public", id: "zzz" })).toBe(false);
  });

  it("prefers a real holiday over a substitute of the same type", () => {
    expect(beats({ type: "public", id: "zzz" }, { type: "public", substitute: true, id: "aaa" })).toBe(true);
    expect(beats({ type: "public", substitute: true, id: "aaa" }, { type: "public", id: "zzz" })).toBe(false);
  });

  it("falls back to the smaller id — the only tiebreak left for two substitutes", () => {
    expect(
      beats({ type: "public", substitute: true, id: "aaa" }, { type: "public", substitute: true, id: "bbb" }),
    ).toBe(true);
    expect(
      beats({ type: "public", substitute: true, id: "bbb" }, { type: "public", substitute: true, id: "aaa" }),
    ).toBe(false);
  });

  it("is a total order — never reports both directions as winners", () => {
    const candidates = [
      { type: "public", id: "a" },
      { type: "public", substitute: true, id: "a" },
      { type: "bank", id: "a" },
      { type: "public", id: "b" },
      { type: "observance", substitute: true, id: "z" },
    ];
    for (const a of candidates) {
      for (const b of candidates) {
        if (a === b) {
          continue;
        }
        expect(beats(a, b) && beats(b, a), `${JSON.stringify(a)} vs ${JSON.stringify(b)}`).toBe(false);
      }
    }
  });

  it("never displaces an identical entry (a stable map keeps the first)", () => {
    const h = { type: "public", id: "same" };
    expect(beats(h, { ...h })).toBe(false);
  });
});

// The rule only matters because real data collides. These two cases USED to be decided by the
// order date-holidays happened to emit them in, and both landed on the substitute.
describe("real collisions resolve to the day that genuinely belongs there", () => {
  it("AL 2027-11-29: Liberation Day beats the moved Independence Day", () => {
    const computed = compute(makeConfig({ country: "AL" }), "en", {
      referenceDate: new Date("2027-11-28T12:00:00"),
    });
    expect(computed.tomorrow.name).toBe("Liberation Day");
  });

  it("TW 2027-04-05: Tomb Sweeping Day beats the moved Children's Day", () => {
    const computed = compute(makeConfig({ country: "TW" }), "en", {
      referenceDate: new Date("2027-04-05T12:00:00"),
    });
    expect(computed.today.name).toBe("Tomb Sweeping Day");
  });

  it("the winner does not depend on the order date-holidays emits", () => {
    // Feed the same two holidays in both orders through the rule and demand one answer.
    const hd = new Holidays("NO");
    hd.setLanguages(["en"]);
    const clash = hd
      .getHolidays(2027)
      .filter(h => h.date.substring(0, 10) === "2027-05-17" && h.type === "public")
      .map(h => ({ type: h.type, substitute: h.substitute, id: toHolidayId(h.name, h.rule), name: h.name }));
    expect(clash.length).toBe(2);

    const winnerOf = (list: typeof clash): string => list.reduce((best, c) => (beats(c, best) ? c : best)).name;
    expect(winnerOf(clash)).toBe(winnerOf([...clash].reverse()));
  });
});

// ─── the rest of the shared surface ─────────────────────────────────────────

describe("typeRank", () => {
  it("public before bank before school before optional before observance", () => {
    expect(["observance", "school", "public", "optional", "bank"].sort((a, b) => typeRank(a) - typeRank(b))).toEqual([
      "public",
      "bank",
      "school",
      "optional",
      "observance",
    ]);
    expect(beats({ type: "public", substitute: true, id: "z" }, { type: "bank", id: "a" })).toBe(true);
  });

  it("ranks the five known types in manifest order", () => {
    expect(HOLIDAY_TYPES.map(t => typeRank(t.key))).toEqual([0, 1, 2, 3, 4]);
  });

  it("ranks an unknown type (bridge days) last", () => {
    expect(typeRank("bridge")).toBe(HOLIDAY_TYPES.length);
  });
});

describe("enabledTypeKeys", () => {
  it("treats an unset flag as the admin default", () => {
    expect(enabledTypeKeys(() => undefined)).toEqual(["public"]);
  });

  it("honours an explicit false on a default-on type", () => {
    expect(enabledTypeKeys(flag => (flag === "typePublic" ? false : undefined))).toEqual([]);
  });

  it("needs an explicit true for a default-off type", () => {
    expect(enabledTypeKeys(flag => (flag === "typeBank" ? true : undefined))).toEqual(["public", "bank"]);
  });
});

describe("bridgeDayName", () => {
  it("covers exactly the languages the adapter presents holiday names in (drift guard)", () => {
    expect(Object.keys(BRIDGE_DAY_NAMES).sort()).toEqual([...SUPPORTED_LANGS].sort());
  });

  it("reduces a language tag to its base language", () => {
    expect(bridgeDayName("zh-cn")).toBe(BRIDGE_DAY_NAMES.zh);
    expect(bridgeDayName("de-DE")).toBe(BRIDGE_DAY_NAMES.de);
  });

  it("falls back to English for an unknown language", () => {
    expect(bridgeDayName("xx")).toBe(BRIDGE_DAY_NAMES.en);
  });
});

describe("shiftKey", () => {
  it("crosses a month boundary", () => {
    expect(shiftKey("2026-01-31", 1)).toBe("2026-02-01");
  });

  it("crosses a year boundary backwards", () => {
    expect(shiftKey("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("survives the spring DST switch (Europe/Berlin, 2026-03-29)", () => {
    expect(shiftKey("2026-03-28", 1)).toBe("2026-03-29");
    expect(shiftKey("2026-03-29", 1)).toBe("2026-03-30");
  });
});

describe("toDateKey and daysBetween", () => {
  it("formats the local calendar date", () => {
    expect(toDateKey(new Date(2026, 0, 5, 0, 0, 30))).toBe("2026-01-05");
    expect(toDateKey(new Date(2026, 11, 31, 23, 59, 30))).toBe("2026-12-31");
  });

  it("counts calendar days, across a year boundary and a DST switch", () => {
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2026-03-28", "2026-04-03")).toBe(6);
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
  });
});

describe("toHolidayId", () => {
  it("derives the id from the rule, cleaned", () => {
    expect(toHolidayId("New Year's Day", "01-01")).toBe("01-01");
    expect(toHolidayId("Good Friday", "easter -2")).toBe("easter_-2");
    expect(toHolidayId("x", "substitutes 12-26 if saturday then next monday")).toBe(
      "substitutes_12-26_if_saturday_then_next_monday",
    );
  });

  it("falls back to the name for a rule too short to be one", () => {
    expect(toHolidayId("Fête du Travail", "x")).toBe("fete_du_travail");
    expect(toHolidayId("Día de Reyes")).toBe("dia_de_reyes");
  });
});

describe("isSubstituteId", () => {
  it("knows a substitute day by its id", () => {
    expect(isSubstituteId("substitutes_12-26_if_saturday_then_next_monday")).toBe(true);
    expect(isSubstituteId("12-26")).toBe(false);
  });
});

describe("readTrimmed and readStringArray — the stored settings, read the same on both sides", () => {
  it("trims a string field and reads anything else as empty", () => {
    expect(readTrimmed({ state: " BY " }, "state")).toBe("BY");
    expect(readTrimmed({ state: 7 }, "state")).toBe("");
    expect(readTrimmed({}, "state")).toBe("");
  });

  it("keeps the strings of a list field and reads anything else as empty", () => {
    expect(readStringArray({ excludeHolidays: ["01-01", 2, "12-26"] }, "excludeHolidays")).toEqual(["01-01", "12-26"]);
    expect(readStringArray({ excludeHolidays: "01-01" }, "excludeHolidays")).toEqual([]);
  });
});

describe("countryNamer — country names in the admin's language", () => {
  it("names a country in the language asked for, not in the library's", () => {
    expect(countryNamer("de")("AT", "Austria")).toBe("Österreich");
    expect(countryNamer("zh-cn")("DE", "Germany")).toBe("德国");
  });

  it("keeps the library's name for a code Intl does not take as a region", () => {
    expect(countryNamer("de")("not-a-region", "Library name")).toBe("Library name");
  });
});

describe("sameCode and isLoadableScopeKey", () => {
  it("a scope code matches regardless of case", () => {
    expect(sameCode("by", "BY")).toBe(true);
    expect(sameCode("BY", "BW")).toBe(false);
  });

  it("only an all-upper-case key can be loaded", () => {
    expect(isLoadableScopeKey("BY")).toBe(true);
    expect(isLoadableScopeKey("Timaru")).toBe(false);
  });
});

describe("buildScopeDays — the window both sides build the days over", () => {
  const inEnglish = { getLanguages: () => ["en"], setLanguages: () => undefined };

  it("reads the year before, the year and the year after", () => {
    const years: number[] = [];
    const source = { ...inEnglish, getHolidays: (y: number) => (years.push(y), []) };
    buildScopeDays(source, 2026, {
      types: ["public"],
      excludes: [],
      bridgeDays: false,
      country: "DE",
      systemLanguage: "en",
    });
    expect(years).toEqual([2025, 2026, 2027]);
  });

  it("adds bridge days only when switched on, named in the system language", () => {
    const thursday = { date: "2026-05-14 00:00:00", name: "Ascension", type: "public", rule: "easter 39" };
    const source = { ...inEnglish, getHolidays: (y: number) => (y === 2026 ? [thursday] : []) };
    const opts = { types: ["public"], excludes: [], country: "DE", systemLanguage: "de" };
    expect(buildScopeDays(source, 2026, { ...opts, bridgeDays: false }).days.has("2026-05-15")).toBe(false);
    expect(buildScopeDays(source, 2026, { ...opts, bridgeDays: true }).days.get("2026-05-15")?.name).toBe("Brückentag");
  });

  it("the names come in the system language, whatever the source spoke before (AT)", () => {
    const hd = new Holidays("AT");
    hd.setLanguages(["en"]);
    const opts = { types: ["public"], excludes: [], bridgeDays: false, country: "AT", systemLanguage: "de" };
    expect(buildScopeDays(hd, 2026, opts).days.get("2026-12-25")?.name).toBe("Christtag");
  });
});

describe("publishedDays — what the runtime publishes today, and the preview shows of another year", () => {
  /**
   * A day list of the given dates, in the order given.
   *
   * @param dates the calendar keys
   */
  const list = (...dates: string[]): Parameters<typeof publishedDays>[0] =>
    new Map(
      dates.map(date => [
        date,
        { date, name: date, type: "public", id: date, occurrence: `${date}@${date}`, fullDay: true },
      ]),
    );

  it("names the holidays from yesterday to the day after tomorrow and the next one, across the year", () => {
    const days = list("2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02");
    const dates = Object.entries(publishedDays(days, "2026-12-31")).map(([channel, day]) => [channel, day?.date]);
    expect(Object.fromEntries(dates)).toEqual({
      yesterday: "2026-12-30",
      today: "2026-12-31",
      tomorrow: "2027-01-01",
      dayAfterTomorrow: "2027-01-02",
      next: "2027-01-01",
    });
  });

  it("leaves out a day that is no holiday; next is the nearest one, whatever the order of the list", () => {
    const { next, ...around } = publishedDays(list("2027-04-05", "2026-01-01", "2027-01-01"), "2026-06-10");
    expect(next?.date).toBe("2027-01-01");
    expect(Object.values(around)).toEqual([undefined, undefined, undefined, undefined]);
    expect(publishedDays(list("2026-06-10"), "2026-06-10").next).toBeUndefined();
  });
});

describe("the calendar list: its damage and the ids that are taken", () => {
  it("names each damage, none for a healthy list", () => {
    const list = [null, { uid: "c1" }, { uid: "c1" }, { id: "x" }, []];
    expect(listDamage({ calendars: list })).toEqual([
      { kind: "entry", position: 1 },
      { kind: "entry", position: 5 },
      { kind: "twice", position: 1 },
      { kind: "twice", position: 2 },
      { kind: "uid", position: 3 },
    ]);
    expect(listDamage({ calendars: "text" })).toEqual([{ kind: "list", position: 0 }]);
    expect(listDamage({ calendars: [{ uid: "c1" }] })).toEqual([]);
  });

  it("taken is what another calendar holds or held, never a calendar's own ids", () => {
    const list = [
      { id: "a", formerIds: ["b", "NO ID", 1] },
      { id: "c", formerIds: "damaged" },
    ];
    expect([...takenIds(list, 0)]).toEqual(["c", ...OLD_ROOT_CHANNELS]);
    expect([...takenIds(list, 1)]).toEqual(["a", "b", ...OLD_ROOT_CHANNELS]);
    expect([...takenIds(list, -1)]).toEqual(["a", "b", "c", ...OLD_ROOT_CHANNELS]);
  });

  it("the channels of the old tree are always taken", () => {
    expect(uniqueCalendarId("today", takenIds([], -1))).toBe("today-2");
  });

  it("only the mark makes a folder name the user's own", () => {
    expect([{}, { idAuto: true }, { idAuto: null }, { idAuto: false }].map(hasOwnId)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });
});
