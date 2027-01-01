import Holidays from "date-holidays";
import { resolveCountry } from "./country";
import {
  CALENDAR_LIST_KEY,
  type CalendarScope,
  FIRST_CALENDAR_UID,
  freshCalendarFields,
  hasOwnId,
  isCalendarId,
  readCalendarList,
  readScope,
  readTrimmed,
  standardIdOf,
  standardNameOf,
  takenIds,
  treeCalendars,
  uniqueCalendarId,
} from "./holiday-shared";
import type { NativeKeyRename } from "./native-key-migration";
import type { Calendar } from "./types";

/**
 * The takeover of 0.20.x for the fleet migration table: every settings key of the one calendar the whole
 * instance was is a rename source onto the calendar list. An update keeps those keys (js-controller never
 * deletes a native key) and adds the manifest's default list beside them; the first start writes the list
 * whichever of them the installation still holds ({@link takenOverList}) and clears every old key — in
 * the one write of migrateNativeKeys.
 *
 * @param list the calendar list the old keys become — called only while one of them holds a value
 * @returns the renames, one per old key
 */
export function legacyTakeover(list: () => unknown): NativeKeyRename[] {
  return [
    { from: "country", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "state", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "region", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "typePublic", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "typeBank", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "typeSchool", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "typeOptional", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "typeObservance", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "excludeHolidays", to: CALENDAR_LIST_KEY, coerce: list },
    { from: "includeBridgeDays", to: CALENDAR_LIST_KEY, coerce: list },
  ];
}

/** The settings keys of 0.20.x and earlier — the sources of the takeover. */
export const LEGACY_SETTING_KEYS: readonly string[] = legacyTakeover(() => undefined).map(r => r.from);

/**
 * Whether the settings still hold the single calendar of 0.20.x — any of its keys with a value.
 *
 * @param native the instance's `native` record
 * @returns true while the takeover is still due
 */
export function hasLegacySettings(native: Record<string, unknown>): boolean {
  return LEGACY_SETTING_KEYS.some(key => native[key] !== undefined && native[key] !== null);
}

/**
 * Where a calendar applies and which holidays it holds.
 *
 * @param settings the calendar record
 * @param systemCountry the system country's code ("" when none resolves)
 * @returns the scope its standard id and name are built from
 */
export function calendarScope(settings: Record<string, unknown>, systemCountry: string): CalendarScope {
  return { ...readScope(settings, stored => resolveCountry(stored).code), systemCountry };
}

/**
 * The first calendar an update builds from the settings of 0.20.x: the same location, types, excludes
 * and bridge days, the standard id (so the old tree moves to a predictable folder; it follows location
 * and types from then on, like every id) and the standard name, marked automatic — it follows the
 * location until the user types one.
 *
 * @param native the instance's `native` record with the keys of 0.20.x
 * @param systemCountry the system country's code ("" when none resolves)
 * @returns the calendar record
 */
export function legacyCalendar(native: Record<string, unknown>, systemCountry: string): Record<string, unknown> {
  const settings = freshCalendarFields();
  for (const key of LEGACY_SETTING_KEYS) {
    if (native[key] !== undefined && native[key] !== null) {
      settings[key] = native[key];
    }
  }
  return {
    uid: FIRST_CALENDAR_UID,
    name: "",
    nameAuto: true,
    id: standardIdOf(calendarScope(settings, systemCountry), new Holidays()),
    ...settings,
  };
}

/**
 * Whether a calendar is the manifest's default as an update adds it: nothing chosen, nothing named. The
 * automatic name the card fills in is no change; a folder name the user typed is one, also when it reads the same.
 *
 * @param calendar the calendar record
 * @returns true while the user has not changed it
 */
function isDefaultCalendar(calendar: Record<string, unknown>): boolean {
  const fresh = freshCalendarFields();
  return (
    calendar.uid === FIRST_CALENDAR_UID &&
    (calendar.nameAuto === true || readTrimmed(calendar, "name") === "") &&
    !hasOwnId(calendar) &&
    calendar.id === standardIdOf(calendarScope(fresh, ""), new Holidays()) &&
    Object.entries(fresh).every(([key, value]) => JSON.stringify(calendar[key]) === JSON.stringify(value))
  );
}

/**
 * The whole calendar list after the takeover of 0.20.x. The user may have edited the list the update added
 * before the first start, so only the untouched default is replaced, at its place; without a first calendar
 * the one of 0.20.x comes last; one the user changed stays, and with it the whole list. The storage merges
 * lists place by place, so no other place may shift. An id another calendar holds or
 * held before gets the next free number ({@link takenIds}).
 *
 * @param current the stored list as the update left it
 * @param calendar the calendar of 0.20.x ({@link legacyCalendar})
 * @returns the list to store; undefined when the setting holds something that is no list — it stays as it is
 */
export function takenOverList(current: unknown, calendar: Record<string, unknown>): unknown[] | undefined {
  if (current === undefined || current === null) {
    return [calendar];
  }
  if (!Array.isArray(current)) {
    return undefined;
  }
  const list = [...(current as unknown[])];
  const records = readCalendarList({ [CALENDAR_LIST_KEY]: list }) ?? [];
  const first = records.filter(c => c.uid === FIRST_CALENDAR_UID);
  if (first.length > 0 && !first.every(isDefaultCalendar)) {
    return list;
  }
  const place = first.length > 0 ? list.indexOf(first[0]) : list.length;
  const taken = takenIds(records, records.indexOf(first[0]));
  list[place] = { ...calendar, id: uniqueCalendarId(calendar.id as string, taken) };
  return list;
}

/**
 * The name of a calendar in one language: the stored one, else the standard name, built by the same
 * function the card uses.
 *
 * @param settings the calendar record
 * @param systemCountry the system country's code
 * @param language the language
 * @returns the name
 */
export function calendarName(settings: Record<string, unknown>, systemCountry: string, language: string): string {
  return (
    readTrimmed(settings, "name") || standardNameOf(calendarScope(settings, systemCountry), language, new Holidays())
  );
}

/** The languages of an ioBroker translation object — the ones of admin/i18n. */
const LANGUAGES: readonly ioBroker.Languages[] = ["en", "de", "ru", "pt", "nl", "fr", "it", "es", "pl", "uk", "zh-cn"];

/**
 * The name a calendar's folder object carries: the user's own name as text, an automatic one in every
 * language, so the admin shows the reader's. The card stores an automatic name as text in the language
 * of its page; that text never counts, the location does.
 *
 * @param settings the calendar record
 * @param systemCountry the system country's code
 * @returns the text, or the translation object
 */
export function calendarFolderName(
  settings: Record<string, unknown>,
  systemCountry: string,
): ioBroker.StringOrTranslated {
  const named = settings.nameAuto === true ? { ...settings, name: "" } : settings;
  if (readTrimmed(named, "name")) {
    return calendarName(named, systemCountry, "en");
  }
  return Object.fromEntries(
    LANGUAGES.map(language => [language, calendarName(named, systemCountry, language)]),
  ) as ioBroker.Translated;
}

/** Why a calendar of the list is not run. */
export interface SkippedCalendar {
  /** Its position in the list, from 1. */
  position: number;
  /**
   * `id`: no usable id; `duplicate`: a calendar before it holds the id; the others as the tree pass names them
   * (`NoPlace` in calendar-tree.ts).
   */
  reason: "id" | "duplicate" | "occupied" | "taken" | "moving" | "held";
  /** The stored id, as far as it is text. */
  id: string;
}

/**
 * The calendars of the list a run works on — each with a usable id, the first of any id that occurs
 * twice (the card refuses to save either; a hand-edited setting may carry them).
 *
 * @param list the stored calendar records
 * @returns the calendars to run and the ones skipped
 */
export function usableCalendars(list: readonly Record<string, unknown>[]): {
  calendars: Calendar[];
  skipped: SkippedCalendar[];
} {
  const calendars: Calendar[] = [];
  const skipped: SkippedCalendar[] = [];
  const tree = treeCalendars(list);
  list.forEach((settings, index) => {
    const { uid, id, usable } = tree[index];
    if (usable) {
      calendars.push({ uid, id, settings });
    } else {
      skipped.push({ position: index + 1, reason: isCalendarId(id) ? "duplicate" : "id", id });
    }
  });
  return { calendars, skipped };
}
