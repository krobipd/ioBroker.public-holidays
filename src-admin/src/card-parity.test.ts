import { describe, expect, it } from "vitest";
import { ALL_TYPES, makeConfig } from "../../test/helpers";
import { buildExcludeOptions, computeInactiveIds, computeOrphanIds } from "./exclude-options";
import {
  buildPreviewHolidays,
  getCountryOptions,
  getRegionOptions,
  getStateOptions,
  type PreviewScope,
} from "./scope-options";
import { computeHolidays, createHolidaysInstance } from "../../src/lib/holiday-engine.js";
import { buildScopeDays, pickHolidayLanguages, toDateKey } from "../../src/lib/holiday-shared.js";
import type { AdapterConfig } from "../../src/lib/types.js";

// The card's preview claims to show what the adapter will publish. Until 0.17.0 that held for
// English and within the year only (audit K1/K2): the card asked date-holidays for the ADMIN
// language alone and computed a single year. These tests hold the card against the RUNTIME, day by
// day, with real data — the card builds its list with the same shared functions, so what is
// measured here is the plumbing around them: window, language, filters.

/**
 * A preview scope: all types, no excludes, no bridge days — overridden as given.
 *
 * @param over the fields that differ
 */
const scope = (over: Partial<PreviewScope>): PreviewScope => ({
  country: "DE",
  state: "",
  region: "",
  types: ALL_TYPES,
  excludeHolidays: [],
  includeBridgeDays: false,
  ...over,
});

/**
 * The card's preview of a scope, in a system language.
 *
 * @param over the scope fields that differ
 * @param systemLanguage the ioBroker system language
 * @param today the day on which the card is opened
 */
const preview = (
  over: Partial<PreviewScope>,
  systemLanguage: string,
  today = "2026-07-01",
): ReturnType<typeof buildPreviewHolidays> => buildPreviewHolidays(scope(over), { systemLanguage, today });

/**
 * The card's exclude list of a scope in 2026.
 *
 * @param over the scope fields that differ
 * @param systemLanguage the ioBroker system language
 * @param dateFormat the system date format
 */
const excludes = (
  over: Partial<PreviewScope>,
  systemLanguage = "en",
  dateFormat = "DD.MM.YYYY",
): ReturnType<typeof buildExcludeOptions> =>
  buildExcludeOptions(scope(over), { systemLanguage, referenceYear: 2026, dateFormat });

/**
 * What the runtime publishes as `today` on every day of `year`, as date → name|type-ish key.
 *
 * @param cfg the scope
 * @param systemLanguage the ioBroker system language
 * @param year the year to walk
 */
function runtimeYear(cfg: AdapterConfig, systemLanguage: string, year: number): Map<string, string> {
  const hd = createHolidaysInstance(cfg);
  const languages = pickHolidayLanguages(systemLanguage, hd.getLanguages());
  hd.setLanguages(languages);
  const out = new Map<string, string>();
  for (let d = new Date(year, 0, 1, 0, 0, 30); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const today = computeHolidays(hd, cfg, { referenceDate: new Date(d), systemLanguage }).today;
    if (today.isHoliday) {
      out.set(toDateKey(d), today.name);
    }
  }
  return out;
}

describe("the card's preview is what the runtime publishes, day by day", () => {
  it("an exclude whose rule a data update rewrote is gone on both sides (HU 24 December)", { timeout: 30000 }, () => {
    const cfg = makeConfig({ country: "HU", holidayTypes: ["public"], excludeHolidays: ["12-24"] });
    const card = preview({ country: "HU", types: ["public"], excludeHolidays: ["12-24"] }, "en", "2027-07-01");
    expect(card.map(p => p.date)).not.toContain("2027-12-24");
    expect(card.map(p => p.date)).toEqual([...runtimeYear(cfg, "en", 2027).keys()].sort());
  });

  for (const [country, state, lang, year] of [
    ["DE", "BY", "de", 2026],
    ["AT", "", "ru", 2026],
    ["RU", "", "ru", 2026],
    ["SA", "", "en", 2027],
  ] as const) {
    // 365 runtime runs per case: well within a second locally, but slow CI runners (Windows) and a
    // coverage run can take several — the default 5 s would make the check flaky, not stricter.
    it(
      `${country}${state ? `/${state}` : ""} ${year}, system language ${lang}, all types, bridge days`,
      { timeout: 30000 },
      () => {
        const cfg = makeConfig({ country, state, holidayTypes: ALL_TYPES, includeBridgeDays: true });
        const card = preview({ country, state, includeBridgeDays: true }, lang, `${year}-07-01`);
        const runtime = runtimeYear(cfg, lang, year);
        expect(card.map(p => p.date)).toEqual([...runtime.keys()].sort());
        for (const p of card) {
          if (p.type !== "bridge") {
            expect(p.name, p.date).toBe(runtime.get(p.date));
          }
        }
      },
    );
  }
});

describe("around New Year the preview carries every day the runtime publishes", () => {
  // DE has a bank holiday on New Year's Eve, RU several days in January, TH New Year's Eve as a public holiday.
  it.each([
    ["DE", 2026],
    ["RU", 2025],
    ["TH", 2026],
  ])("%s, 25 December %i to 8 January", { timeout: 30000 }, (country, lastYear) => {
    const cfg = makeConfig({ country, holidayTypes: ["public", "bank"], includeBridgeDays: true });
    const hd = createHolidaysInstance(cfg);
    hd.setLanguages(pickHolidayLanguages("en", hd.getLanguages()));
    const years = new Map([lastYear, lastYear + 1].map(y => [y, [...runtimeYear(cfg, "en", y).keys()]]));
    for (let k = 0; k < 15; k++) {
      const now = new Date(lastYear, 11, 25 + k, 0, 0, 30);
      const { yesterday, today, tomorrow, dayAfterTomorrow, next } = computeHolidays(hd, cfg, {
        referenceDate: now,
        systemLanguage: "en",
      });
      const around = [yesterday, today, tomorrow, dayAfterTomorrow].flatMap((day, i) =>
        day.isHoliday ? [toDateKey(new Date(lastYear, 11, 25 + k + i - 1))] : [],
      );
      const published = [...around, next.date];
      const card = preview({ country, types: ["public", "bank"], includeBridgeDays: true }, "en", toDateKey(now));
      expect(
        card.map(p => p.date),
        toDateKey(now),
      ).toEqual([...new Set([...years.get(now.getFullYear())!, ...published])].sort());
    }
  });
});

describe("preview entries", () => {
  it("date, name and type of each are those of the shared builder", () => {
    const over = { types: ["public", "bank"], excludeHolidays: ["05-01"], includeBridgeDays: true };
    const hd = createHolidaysInstance(makeConfig({ country: "DE" }));
    hd.setLanguages(pickHolidayLanguages("en", hd.getLanguages()));
    const { days } = buildScopeDays(hd, 2026, {
      types: over.types,
      excludes: over.excludeHolidays,
      bridgeDays: true,
      country: "DE",
      bridgeName: "",
    });
    const built = [...days.values()].filter(d => d.date.startsWith("2026-"));
    expect(preview(over, "en")).toEqual(
      built.map(({ date, name, type }) => ({ date, name, type })).sort((a, b) => a.date.localeCompare(b.date)),
    );
  });
});

describe("preview window and year boundary (audit K2)", () => {
  it("AT in the middle of 2026, all types: nothing outside 2026, no bridge day on New Year's Day 2027", () => {
    const card = preview({ country: "AT", includeBridgeDays: true }, "de");
    expect(card.every(p => p.date.startsWith("2026"))).toBe(true);
    expect(card.some(p => p.type === "bridge" && p.date.endsWith("-01-01"))).toBe(false);
  });
});

describe("names in the system language, like the runtime (audit K1)", () => {
  it("a Russian system and Andorra (no Russian data): English names, not Catalan/Spanish", () => {
    expect(preview({ country: "AD", types: ["public"] }, "ru").map(p => p.name)).toContain("Epiphany");
  });

  it("zh-cn reaches the Chinese names where the data has them (CN), English where not (SG)", () => {
    const cn = preview({ country: "CN", types: ["public"] }, "zh-cn");
    expect(cn.find(p => p.date === "2026-01-01")?.name).toBe("元旦");
    // SG's data carries English only — the runtime publishes English there, so does the card.
    const sg = preview({ country: "SG", types: ["public"] }, "zh-cn");
    expect(sg.find(p => p.date === "2026-01-01")?.name).toBe("New Year’s Day");
  });
});

describe("country names in the admin language (audit K3)", () => {
  it("German labels for countries date-holidays only names in their own language", () => {
    const labels = getCountryOptions("de").map(o => o.label);
    expect(labels).toContain("Japan (JP)");
    expect(labels).toContain("Griechenland (GR)");
  });
});

describe("scopes date-holidays cannot load are marked", () => {
  it("the bundled data has none since 3.38.1: NZ/CAN Timaru and the Cook Islands' islands are plain options", () => {
    expect(getRegionOptions("NZ", "CAN", "en").find(o => o.value === "TIMARU")?.unloadable).toBeUndefined();
    expect(getStateOptions("CK", "en").some(o => o.unloadable)).toBe(false);
    expect(getStateOptions("DE", "en").some(o => o.unloadable)).toBe(false);
  });
});

describe("exclude list: substitutes go with their holiday, switched-off types are kept", () => {
  it("GB 2026 offers Boxing Day, not its substitute day", () => {
    const opts = excludes({ country: "GB", types: ["public"] });
    expect(opts.some(o => o.id === "12-26")).toBe(true);
    expect(opts.some(o => o.label.includes("substitute"))).toBe(false);
  });

  it("names holidays in the system language like the runtime (Russian system, Andorra: English)", () => {
    expect(excludes({ country: "AD", types: ["public"] }, "ru").map(o => o.label)).toContain("Epiphany (06.01.)");
  });

  it("the label follows the system date format", () => {
    const [first] = excludes({ types: ["public"] }, "en", "MM/DD/YYYY");
    expect(first.label).toBe("New Year’s Day (01/01)");
  });

  it("an exclude of a switched-off type is inactive, not an orphan", () => {
    const enabled = excludes({ state: "BY", types: ["public"] });
    const all = excludes({ state: "BY" });
    const observance = all.find(o => !enabled.some(e => e.id === o.id));
    expect(observance).toBeDefined();
    const stored = [observance!.id, "gone_forever"];
    expect(computeInactiveIds(stored, enabled, all)).toEqual([observance!.id]);
    expect(computeOrphanIds(stored, all)).toEqual(["gone_forever"]);
  });
});
