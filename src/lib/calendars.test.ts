import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  calendarFolderName,
  calendarName,
  calendarScope,
  hasLegacySettings,
  LEGACY_SETTING_KEYS,
  legacyCalendar,
  legacyTakeover,
  takenOverList,
  usableCalendars,
} from "./calendars";
import { ioPackage } from "../../test/helpers";
import { CALENDAR_LIST_KEY, HOLIDAY_TYPES, readCalendarList } from "./holiday-shared";

describe("legacyTakeover — the old keys in the fleet migration table", () => {
  it("names every settings key of 0.20.x, the five type flags among them", () => {
    expect(LEGACY_SETTING_KEYS).toEqual([
      "country",
      "state",
      "region",
      ...HOLIDAY_TYPES.map(t => t.flag),
      "excludeHolidays",
      "includeBridgeDays",
    ]);
  });

  it("renames each of them onto the calendar list with the list it is given", () => {
    const list = (): unknown => [{ uid: "c1" }];
    for (const rename of legacyTakeover(list)) {
      expect(rename.to).toBe(CALENDAR_LIST_KEY);
      expect(rename.coerce?.(undefined)).toEqual([{ uid: "c1" }]);
    }
  });
});

describe("hasLegacySettings — the takeover of 0.20.x is due", () => {
  it("while any key of the single calendar still holds a value", () => {
    expect(hasLegacySettings({ country: "DE", calendars: [] })).toBe(true);
    expect(hasLegacySettings({ typePublic: false })).toBe(true);
    expect(hasLegacySettings({ excludeHolidays: [] })).toBe(true);
  });

  it("not once every key is cleared (null) or absent", () => {
    expect(hasLegacySettings(Object.fromEntries(LEGACY_SETTING_KEYS.map(k => [k, null])))).toBe(false);
    expect(hasLegacySettings({ calendars: [], deleteRecordedStates: true })).toBe(false);
  });
});

describe("legacyCalendar — the first calendar from the settings of 0.20.x", () => {
  it("keeps every setting and gets the standard id and the automatic name", () => {
    expect(
      legacyCalendar(
        {
          country: "AT",
          state: "",
          region: "",
          typePublic: false,
          typeBank: true,
          excludeHolidays: ["12-24"],
          includeBridgeDays: true,
        },
        "DE",
      ),
    ).toEqual({
      uid: "c1",
      name: "",
      nameAuto: true,
      id: "at-bank",
      country: "AT",
      state: "",
      region: "",
      typePublic: false,
      typeBank: true,
      typeSchool: false,
      typeOptional: false,
      typeObservance: false,
      excludeHolidays: ["12-24"],
      includeBridgeDays: true,
    });
  });

  it("no country stored: the calendar follows the system country, its areas named from it", () => {
    expect(legacyCalendar({ country: "", state: "6", typePublic: true }, "AT").id).toBe("system-steiermark-public");
  });

  it("the calendar a new instance starts with carries that same id", () => {
    const { calendars } = (ioPackage() as unknown as { native: { calendars: Record<string, unknown>[] } }).native;
    expect(calendars).toHaveLength(1);
    expect(calendars[0]).toMatchObject({ country: "", typePublic: true, typeBank: false, id: "system-public" });
  });

  it("bridge days and excluded holidays stay out of the id", () => {
    const settings = { country: "DE", state: "BY", typePublic: true };
    const extras = { includeBridgeDays: true, excludeHolidays: ["01-06"] };
    expect(legacyCalendar({ ...settings, ...extras }, "").id).toBe("de-by-public");
  });

  it("a stored country NAME resolves like the runtime resolves it", () => {
    expect(calendarScope({ country: "Austria", typeBank: true }, "").country).toBe("AT");
    expect(legacyCalendar({ country: "Austria", typePublic: true }, "").id).toBe("at-public");
  });
});

describe("calendarName", () => {
  it("the stored name wins", () => {
    expect(calendarName({ name: " Mine ", country: "DE", typePublic: true }, "", "en")).toBe("Mine");
  });

  it("an empty name is the standard name in the system language", () => {
    expect(calendarName({ name: "", country: "DE", state: "BY", typePublic: true }, "", "de")).toBe(
      "Deutschland · Bayern",
    );
  });
});

describe("calendarFolderName", () => {
  /** The languages of admin/i18n — every one of them goes into a translated object name. */
  const languages = readdirSync(join(__dirname, "../../admin/i18n")).map(file => file.replace(".json", ""));
  const bavaria = { country: "DE", state: "BY", typePublic: true };

  it("an automatic name is a translation object in every language of the adapter", () => {
    const name = calendarFolderName({ ...bavaria, name: "", nameAuto: true }, "") as Record<string, string>;
    expect(Object.keys(name).sort()).toEqual([...languages].sort());
    expect(name).toMatchObject({ en: "Germany · Bayern", de: "Deutschland · Bayern", fr: "Allemagne · Bayern" });
  });

  it("a calendar that follows the system country says so in every language", () => {
    const name = calendarFolderName({ state: "BY", name: "", nameAuto: true }, "DE");
    expect(name).toMatchObject({
      en: "System country · Bayern",
      de: "Systemland · Bayern",
      "zh-cn": "系统国家 · Bayern",
    });
  });

  it("the text the card stored for an automatic name does not count — the location does", () => {
    const empty = calendarFolderName({ ...bavaria, name: "", nameAuto: true }, "");
    expect(calendarFolderName({ ...bavaria, name: "Deutschland · Berlin", nameAuto: true }, "")).toEqual(empty);
  });

  it("the user's own name stays the text it is, an emptied one gives way to the location", () => {
    expect(calendarFolderName({ ...bavaria, name: " Oma Erna ", nameAuto: false }, "")).toBe("Oma Erna");
    expect(calendarFolderName({ ...bavaria, name: "Oma Erna" }, "")).toBe("Oma Erna");
    expect(calendarFolderName({ ...bavaria, name: " ", nameAuto: false }, "")).toMatchObject({
      en: "Germany · Bayern",
    });
  });
});

describe("readCalendarList", () => {
  it("is null when the setting holds no list — a damaged setting", () => {
    expect(readCalendarList({})).toBeNull();
    expect(readCalendarList({ calendars: "x" })).toBeNull();
  });

  it("drops entries that are no records", () => {
    expect(readCalendarList({ calendars: [{ id: "a" }, null, 3, [], { id: "b" }] })).toEqual([
      { id: "a" },
      { id: "b" },
    ]);
  });
});

describe("takenOverList — the calendar of 0.20.x in the list as the update left it", () => {
  const old = legacyCalendar({ country: "DE", state: "BY" }, "AT");

  it("without a list it is the list, and something that is no list stays", () => {
    expect(takenOverList(undefined, old)).toEqual([old]);
    expect(takenOverList(null, old)).toEqual([old]);
    expect(takenOverList("broken", old)).toBeUndefined();
  });

  it("an entry that is no calendar keeps its place, the storage merges lists place by place", () => {
    const mine = { uid: "k2", id: "ch-public" };
    expect(takenOverList([null, mine], old)).toEqual([null, mine, old]);
  });

  it("changes nothing in the list it is given", () => {
    const list = [{ uid: "k2", id: "ch-public" }];
    takenOverList(list, old);
    expect(list).toEqual([{ uid: "k2", id: "ch-public" }]);
  });
});

describe("usableCalendars", () => {
  it("runs each calendar with a valid id, the first of an id held twice", () => {
    const { calendars, skipped } = usableCalendars([
      { uid: "c1", id: "a" },
      { uid: "c2", id: "B C" },
      { uid: "c3", id: "a" },
      { uid: "c4" },
      { id: "d" },
    ]);
    expect(calendars.map(c => [c.uid, c.id])).toEqual([
      ["c1", "a"],
      ["", "d"],
    ]);
    expect(skipped).toEqual([
      { position: 2, reason: "id", id: "B C" },
      { position: 3, reason: "duplicate", id: "a" },
      { position: 4, reason: "id", id: "" },
    ]);
  });
});
