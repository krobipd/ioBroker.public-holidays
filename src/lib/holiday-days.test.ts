import { readFileSync } from "node:fs";
import { join } from "node:path";
import Holidays from "date-holidays";
import { describe, expect, it } from "vitest";
import {
  addBridgeDays,
  buildDayMap,
  currentExcludes,
  excludeKey,
  expandHolidayDays,
  formatDateForDisplay,
  formatDayMonth,
  isFullDay,
  otherAreaRuleIds,
  pickHolidayLanguages,
  scopeHolidays,
  type SourceHoliday,
  substituteBases,
  toHolidayId,
  weekendDays,
} from "./holiday-shared";

/**
 * Every holiday of a scope over the years given, all types, as date-holidays hands them over.
 *
 * @param years the years
 * @param country the country code
 * @param state the state code
 */
function raws(years: number[], country: string, state?: string): SourceHoliday[] {
  const hd = new Holidays(country, state ?? "");
  hd.setLanguages(["en"]);
  return years.flatMap(y => hd.getHolidays(y) as SourceHoliday[]);
}

function find(list: SourceHoliday[], pred: (h: SourceHoliday) => boolean): SourceHoliday {
  const h = list.find(pred);
  if (!h) {
    throw new Error("holiday not in the data");
  }
  return h;
}

describe("expandHolidayDays — every day a holiday covers (real date-holidays data)", () => {
  it("RU New Year holidays `01-02 P5D` cover 2 to 6 January", () => {
    const h = find(raws([2026], "RU"), x => x.rule === "01-02 P5D");
    expect(expandHolidayDays(h)).toEqual(["2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05", "2026-01-06"]);
  });

  it("KR Chuseok `P3D` covers three days", () => {
    const h = find(raws([2026], "KR"), x => x.name === "Korean Thanksgiving");
    expect(expandHolidayDays(h)).toEqual(["2026-09-24", "2026-09-25", "2026-09-26"]);
  });

  it("TR Eid al-Fitr starts on the eve (-0600) — the eve is not a day, three days are", () => {
    const h = find(raws([2026], "TR"), x => /Eid al-Fitr/.test(x.name));
    expect(h.date).toBe("2026-03-20 00:00:00 -0600");
    expect(expandHolidayDays(h)).toEqual(["2026-03-20", "2026-03-21", "2026-03-22"]);
  });

  it("a holiday from the eve that ends at noon: the day it ends on is none, the six hours before it are not added", () => {
    // `1 Shawwal PT90H`, the rule TR carried before date-holidays shortened it to PT78H
    const start = new Date("2026-03-19T18:00:00");
    const end = new Date("2026-03-23T12:00:00");
    expect(expandHolidayDays({ date: "2026-03-20 00:00:00 -0600", start, end })).toEqual([
      "2026-03-20",
      "2026-03-21",
      "2026-03-22",
    ]);
  });

  it("IL Passover intermediate days `16 Nisan P5D` cover five days, not the eve", () => {
    const h = find(raws([2026], "IL"), x => x.rule === "16 Nisan P5D");
    expect(expandHolidayDays(h)).toEqual(["2026-04-03", "2026-04-04", "2026-04-05", "2026-04-06", "2026-04-07"]);
  });

  it("a one-day holiday and a part-day holiday stay one day", () => {
    const de = raws([2026], "DE");
    expect(expandHolidayDays(find(de, x => x.rule === "10-03"))).toEqual(["2026-10-03"]);
    expect(expandHolidayDays(find(de, x => x.date.startsWith("2026-12-24")))).toEqual(["2026-12-24"]);
  });

  it("without start/end (defensive) the first day is all there is", () => {
    expect(expandHolidayDays({ date: "2026-01-02 00:00:00" })).toEqual(["2026-01-02"]);
  });

  it("a multi-day holiday across the year boundary continues into January", () => {
    const start = new Date("2026-12-30T00:00:00");
    const end = new Date("2027-01-02T00:00:00");
    expect(expandHolidayDays({ date: "2026-12-30 00:00:00", start, end })).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
  });
});

describe("isFullDay — only a whole day off starts a bridge day", () => {
  it("midnight and eve starts are whole days, 14:00 is not", () => {
    expect(isFullDay({ date: "2026-10-03 00:00:00" })).toBe(true);
    expect(isFullDay({ date: "2026-03-20 00:00:00 -0600" })).toBe(true);
    expect(isFullDay({ date: "2026-12-24 14:00:00" })).toBe(false);
  });
});

describe("weekendDays — the country's own weekend", () => {
  it("Saturday + Sunday by default, Friday + Saturday where the country rests then", () => {
    expect(weekendDays("DE")).toEqual([6, 0]);
    expect(weekendDays("sa")).toEqual([5, 6]);
    expect(weekendDays("BD")).toEqual([5, 6]);
    expect(weekendDays("IR")).toEqual([5]);
    expect(weekendDays("IN")).toEqual([0]);
  });

  // The table is held against its two sources for EVERY country date-holidays knows: the weekend the
  // holiday data itself declares (only BD differs from Saturday + Sunday there), otherwise Unicode
  // CLDR as Node's Intl reports it. A new country, or a CLDR change, fails here instead of quietly
  // putting bridge days on a weekend.
  it("matches date-holidays' own data, otherwise CLDR, for every country", () => {
    const data = JSON.parse(
      readFileSync(join(__dirname, "..", "..", "node_modules", "date-holidays", "data", "holidays.json"), "utf8"),
    ) as { holidays: Record<string, { weekend?: string[] }> };
    const day: Record<string, number> = {
      sunday: 0,
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6,
    };
    const mismatches: string[] = [];
    for (const code of Object.keys(new Holidays().getCountries())) {
      const own = data.holidays[code]?.weekend?.map(d => day[d.toLowerCase()]);
      const locale = new Intl.Locale(`und-${code}`) as Intl.Locale & {
        getWeekInfo?: () => { weekend: number[] };
        weekInfo?: { weekend: number[] };
      };
      const cldr = (locale.getWeekInfo?.() ?? locale.weekInfo)?.weekend.map(d => d % 7);
      const expected = own ?? cldr ?? [6, 0];
      const actual = weekendDays(code);
      if ([...actual].sort().join() !== [...expected].sort().join()) {
        mismatches.push(`${code}: table ${actual.join(",")} vs source ${expected.join(",")}`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});

describe("excludeKey — the date part of an id", () => {
  it("strips the substitute prefix and cuts before the first condition", () => {
    expect(excludeKey("12-26")).toBe("12-26");
    expect(excludeKey("substitutes_12-26_if_saturday_then_next_monday_if_sunday_then_next_tuesday")).toBe("12-26");
    expect(excludeKey("04-25_and_if_saturday_then_next_monday")).toBe("04-25");
    expect(excludeKey("12-26_not_on_sunday")).toBe("12-26");
    expect(excludeKey("substitutes_korean_4-0-8_if_saturdaysunday_then_next_monday")).toBe("korean_4-0-8");
  });
});

describe("substituteBases — which holiday a substitute day stands in for", () => {
  it("GB Boxing Day's substitute belongs to Boxing Day", () => {
    const bases = substituteBases(raws([2026], "GB"));
    expect(bases.get("substitutes_12-26_if_saturday_then_next_monday_if_sunday_then_next_tuesday")).toBe("12-26");
  });

  it("US-TX: excluding Emancipation Day (06-19) leaves Juneteenth's substitute day standing", () => {
    // Both fall on 19 June; date-holidays gives Juneteenth and its substitute ONE id, so the
    // substitute needs no attribution — what matters is that it never lands on Emancipation Day.
    const list = raws([2021, 2022, 2023, 2027], "US", "TX");
    const sub = find(list, x => x.substitute === true && x.name.startsWith("Juneteenth"));
    const subId = toHolidayId(sub.name, sub.rule);
    expect(substituteBases(list).get(subId)).not.toBe("06-19");
    const days = buildDayMap(list, { types: ["public", "observance"], excludes: ["06-19"] });
    expect([...days.values()].some(d => d.id === subId && d.substitute === true)).toBe(true);
  });

  it("two holidays on one date: excluding one of them leaves the other", () => {
    const list: SourceHoliday[] = [
      { date: "2027-06-19 00:00:00", name: "Emancipation Day", type: "public", rule: "06-19" },
      { date: "2027-06-19 00:00:00", name: "Juneteenth", type: "public", rule: "06-19 if sunday then next monday" },
    ];
    const left = (exclude: SourceHoliday): (string | undefined)[] =>
      [...buildDayMap(list, { types: ["public"], excludes: [toHolidayId(exclude.name, exclude.rule)] }).values()].map(
        d => d.name,
      );
    expect(left(list[0])).toEqual(["Juneteenth"]);
    expect(left(list[1])).toEqual(["Emancipation Day"]);
  });

  it("HK: the moved day of a year where the holiday itself is not emitted still finds its holiday", () => {
    // 2027-12-26 is a Sunday: date-holidays emits only the substitute rule that year.
    const bases = substituteBases(raws([2026, 2027], "HK"));
    expect(bases.get("substitutes_12-26_if_sunday_then_next_monday")).toBe("12-26_not_on_sunday");
  });
});

describe("buildDayMap — the day list runtime and card share", () => {
  const gb = raws([2026], "GB");

  it("excluding a holiday excludes its substitute day (GB Boxing Day 2026-12-28)", () => {
    const all = buildDayMap(gb, { types: ["public"], excludes: [] });
    expect(all.get("2026-12-28")?.name).toBe("Boxing Day (substitute day)");
    const without = buildDayMap(gb, { types: ["public"], excludes: ["12-26"] });
    expect(without.has("2026-12-26")).toBe(false);
    expect(without.has("2026-12-28")).toBe(false);
  });

  it("an excluded substitute id removes the substitute only — never widened to its holiday", () => {
    const id = "substitutes_12-26_if_saturday_then_next_monday_if_sunday_then_next_tuesday";
    const days = buildDayMap(gb, { types: ["public"], excludes: [id] });
    expect(days.has("2026-12-26")).toBe(true);
    expect(days.has("2026-12-28")).toBe(false);
  });

  it("every day of a multi-day holiday is listed, sharing one occurrence", () => {
    const days = buildDayMap(raws([2026], "RU"), { types: ["public"], excludes: [] });
    const occurrences = ["2026-01-02", "2026-01-06"].map(k => days.get(k)?.occurrence);
    expect(occurrences[0]).toBeDefined();
    expect(occurrences[0]).toBe(occurrences[1]);
    expect(days.get("2026-01-07")?.name).toBe("Christmas Day");
  });

  it("an excluded multi-day holiday disappears on every day", () => {
    const id = "01-02_p5d";
    const days = buildDayMap(raws([2026], "RU"), { types: ["public"], excludes: [id] });
    expect(["2026-01-02", "2026-01-03", "2026-01-06"].some(k => days.has(k))).toBe(false);
  });
});

describe("addBridgeDays — triggers and the country's weekend", () => {
  it("observances do not start a bridge day (DE Weiberfastnacht, Thursday 2026-02-12)", () => {
    const de = raws([2025, 2026, 2027], "DE");
    const days = buildDayMap(de, { types: ["public", "observance"], excludes: [] });
    expect(days.get("2026-02-12")?.type).toBe("observance");
    addBridgeDays(days, [2026], weekendDays("DE"), "Bridge day");
    expect(days.has("2026-02-13")).toBe(false);
  });

  it("a part-day bank holiday does not start one (synthetic Tuesday 14:00)", () => {
    const partDay: SourceHoliday = { date: "2026-06-02 14:00:00", name: "Afternoon off", type: "bank", rule: "x-part" };
    const days = buildDayMap([partDay], { types: ["bank"], excludes: [] });
    addBridgeDays(days, [2026], weekendDays("DE"), "Bridge day");
    expect(days.has("2026-06-01")).toBe(false);
  });

  it("a follow-up day of a multi-day holiday is a holiday, never a bridge day (KR Chuseok 2026-09-25)", () => {
    const days = buildDayMap(raws([2025, 2026, 2027], "KR"), { types: ["public"], excludes: [] });
    addBridgeDays(days, [2026], weekendDays("KR"), "Bridge day");
    expect(days.get("2026-09-25")?.type).toBe("public");
  });

  it("a follow-up day of a multi-day holiday starts a bridge day like any whole day off", () => {
    // Tuesday 12 to Thursday 14 May 2026 (synthetic P3D): only the THIRD day is a Thursday.
    const multi: SourceHoliday = {
      date: "2026-05-12 00:00:00",
      start: new Date("2026-05-12T00:00:00"),
      end: new Date("2026-05-15T00:00:00"),
      name: "Three days",
      type: "public",
      rule: "05-12 P3D",
    };
    const days = buildDayMap([multi], { types: ["public"], excludes: [] });
    addBridgeDays(days, [2026], weekendDays("DE"), "Bridge day");
    expect(days.get("2026-05-15")?.type).toBe("bridge");
  });

  it("with a Friday + Saturday weekend the Friday is never a bridge day (SA 2026)", () => {
    const days = buildDayMap(raws([2025, 2026, 2027], "SA"), { types: ["public"], excludes: [] });
    addBridgeDays(days, [2026], weekendDays("SA"), "Bridge day");
    const fridays = [...days.values()].filter(
      d => d.type === "bridge" && new Date(`${d.date}T00:00:00`).getDay() === 5,
    );
    expect(fridays).toEqual([]);
  });
});

describe("pickHolidayLanguages — the language the runtime publishes in", () => {
  it("the system language when the data carries it, English behind it", () => {
    expect(pickHolidayLanguages("de", ["de", "en"])).toEqual(["de", "en"]);
    expect(pickHolidayLanguages("en", ["de", "en"])).toEqual(["en"]);
  });

  it("zh-cn is zh", () => {
    expect(pickHolidayLanguages("zh-cn", ["zh", "en"])).toEqual(["zh", "en"]);
  });

  it("English when the country's data lacks the language, or the language is not one of ioBroker's", () => {
    expect(pickHolidayLanguages("ru", ["es", "ca", "en"])).toEqual(["en"]);
    expect(pickHolidayLanguages("ja", ["ja", "en"])).toEqual(["en"]);
  });

  // Against the languages the real data carries: Swedish exists for SE but is no ioBroker language —
  // passing it through would give a half-translated tree.
  it.each([
    ["de", "DE", ["de", "en"]],
    ["DE", "DE", ["de", "en"]],
    ["de-AT", "AT", ["de-at", "de", "en"]],
    ["de", "AT", ["de-at", "de", "en"]],
    ["de", "CH", ["de-ch", "de", "en"]],
    ["fr", "CH", ["fr", "en"]],
    ["en", "AT", ["en"]],
    ["en", "US", ["en-us", "en"]],
    ["en", "GB", ["en"]],
    ["fr", "FR", ["fr", "en"]],
    ["it", "IT", ["it", "en"]],
    ["es", "ES", ["es", "en"]],
    ["pt", "PT", ["pt", "en"]],
    ["nl", "NL", ["nl", "en"]],
    ["pl", "PL", ["pl", "en"]],
    ["ru", "RU", ["ru", "en"]],
    ["sv", "SE", ["en"]],
    ["zh", "DE", ["en"]],
    ["", "DE", ["en"]],
    ["xx", "DE", ["en"]],
  ])("system %s, country %s → %j", (system, country, expected) => {
    expect(pickHolidayLanguages(system, new Holidays(country).getLanguages())).toEqual(expected);
  });
});

describe("the country's own holiday names", () => {
  it.each([
    ["AT", "de", "2027-12-25", "Christtag"],
    ["AT", "de", "2027-12-26", "Stefanitag"],
    ["AT", "de", "2027-10-26", "Nationalfeiertag"],
    ["AT", "en", "2027-12-25", "Christmas Day"],
    ["DE", "de", "2027-12-25", "1. Weihnachtstag"],
    ["DE", "de", "2027-12-26", "2. Weihnachtstag"],
    ["US", "en", "2027-09-06", "Labor Day"],
    ["GB", "en", "2027-12-26", "Boxing Day"],
  ])("%s, system language %s: %s is %s", (country, system, date, name) => {
    const hd = new Holidays(country);
    hd.setLanguages(pickHolidayLanguages(system, hd.getLanguages()));
    expect(hd.getHolidays(2027).find(h => h.date.startsWith(date))?.name).toBe(name);
  });

  it("no holiday leaves the list through the country's names (date-holidays drops same name + same start)", () => {
    const publicDays = (country: string, state: string, languages: string[]): string[] => {
      const hd = new Holidays(country, state);
      hd.setLanguages(languages);
      const days = buildDayMap(scopeHolidays(hd, 2027).raws, { types: ["public"], excludes: [] });
      return [...days.values()].map(d => `${d.date} ${d.id}`);
    };
    for (const [country, own, plain] of [
      ["AT", "de-at", "de"],
      ["CH", "de-ch", "de"],
      ["US", "en-us", "en"],
    ]) {
      for (const state of ["", ...Object.keys(new Holidays().getStates(country) ?? {})]) {
        expect(publicDays(country, state, [own, plain, "en"]), `${country}/${state}`).toEqual(
          publicDays(country, state, [plain, "en"]),
        );
      }
    }
  });
});

describe("currentExcludes — an exclude outlives a rewritten rule", () => {
  const day = (rule: string, name = rule): SourceHoliday => ({
    date: "2027-01-01 00:00:00",
    name,
    type: "public",
    rule,
  });
  const run = (stored: string[], rules: string[], elsewhere: string[] = []): { ids: string[]; asked: number } => {
    let asked = 0;
    const ids = currentExcludes(
      stored,
      rules.map(r => day(r)),
      () => {
        asked++;
        return new Set(elsewhere.map(r => toHolidayId("", r)));
      },
    );
    return { ids, asked };
  };

  it.each([
    ["HU Christmas Eve", "12-24", "12-24 since 2026"],
    ["EC Labour Day", "05-01", "05-01 if tuesday then previous monday if saturday then previous friday"],
    ["AU-TAS New Year", "01-01_if_saturday_then_next_monday", "01-01 if saturday,sunday then next monday"],
    ["KR Buddha", "korean_4-0-8", "korean 4-0-8 since 2018"],
    ["TR Eid", "1_shawwal_pt90h", "1 Shawwal PT78H"],
  ])("%s: %s → the id the holiday has today", (_what, stored, rule) => {
    expect(run([stored], [rule, "12-26"]).ids).toEqual([toHolidayId("", rule)]);
  });

  it("an id the scope still carries stays, without building the country", () => {
    expect(run(["12-24"], ["12-24", "12-24 14:00 since 2026"])).toEqual({ ids: ["12-24"], asked: 0 });
  });

  it("an id that lives on elsewhere in the country is a leftover, not a rewritten rule", () => {
    // US: Emancipation Day (TX, 06-19) must not become Juneteenth when the state is narrowed away.
    const rule = "06-19 and if sunday then next monday";
    expect(run(["06-19"], [rule], ["06-19"])).toEqual({ ids: ["06-19"], asked: 1 });
  });

  it("two holidays on the same date part: nothing is guessed", () => {
    expect(run(["06-19"], ["06-19 since 2021", "06-19 if sunday then next monday"])).toEqual({
      ids: ["06-19"],
      asked: 0,
    });
  });

  it("a moved day alone never becomes the holiday itself, a substitute never its holiday", () => {
    const moved = "chinese_01-0-01_if_monday_then_next_friday";
    expect(run([moved], ["chinese 01-0-01"]).ids).toEqual([moved]);
    const substitute = "substitutes_12-26_if_saturday_then_next_monday";
    expect(run([substitute], ["12-26"]).ids).toEqual([substitute]);
  });

  it("different months of one weekday rule are different holidays", () => {
    expect(run(["1st_monday_in_may"], ["1st monday in august"]).ids).toEqual(["1st_monday_in_may"]);
  });

  it("two stored ids of one holiday become one", () => {
    expect(run(["12-24", "12-24_since_2026"], ["12-24 since 2026"]).ids).toEqual(["12-24_since_2026"]);
  });
});

describe("otherAreaRuleIds — the rules of the country's other areas", () => {
  const make = (country: string, state = "", region = ""): Holidays => new Holidays(country, state, region);

  it("holds what only another state has, not what the scope itself carries", () => {
    // Thuringia alone has 20 September, Bavaria itself has Epiphany.
    const others = otherAreaRuleIds(make("DE", "BY"), "DE", make);
    expect(others.has("09-20")).toBe(true);
    expect(others.has("01-06")).toBe(false);
  });

  it("a rule the scope still carries behind a newer one does not count (HU 24 December)", () => {
    expect(otherAreaRuleIds(make("HU"), "HU", make).has("12-24")).toBe(false);
  });
});

describe("formatDateForDisplay — the log line's date in the system format", () => {
  it("renders the ISO key in the system date format, two-digit years too", () => {
    expect(formatDateForDisplay("2026-10-26", "DD.MM.YYYY")).toBe("26.10.2026");
    expect(formatDateForDisplay("2026-10-26", "MM/DD/YYYY")).toBe("10/26/2026");
    expect(formatDateForDisplay("2026-10-26", "YYYY.MM.DD")).toBe("2026.10.26");
    expect(formatDateForDisplay("2026-10-26", "DD.MM.YY")).toBe("26.10.26");
  });

  it("returns the key unchanged for an empty or unrecognized format, or a malformed key", () => {
    expect(formatDateForDisplay("2026-10-26", "")).toBe("2026-10-26");
    expect(formatDateForDisplay("2026-10-26", "garbage")).toBe("2026-10-26");
    expect(formatDateForDisplay("", "DD.MM.YYYY")).toBe("");
    expect(formatDateForDisplay("26.10.2026", "DD.MM.YYYY")).toBe("26.10.2026");
  });
});

describe("formatDayMonth — the card's chips in the system date format", () => {
  it("follows the order and separator of the format", () => {
    expect(formatDayMonth("2026-05-14", "DD.MM.YYYY")).toBe("14.05.");
    expect(formatDayMonth("2026-05-14", "MM/DD/YYYY")).toBe("05/14");
    expect(formatDayMonth("2026-05-14", "YYYY-MM-DD")).toBe("05-14");
    expect(formatDayMonth("2026-05-14", "")).toBe("14.05.");
  });
});
