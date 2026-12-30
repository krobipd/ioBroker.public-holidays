// The calendar list in the instance settings (concept accepted by krobi 2026-11-20 22:43): reading it,
// what is wrong with a damaged one, and the ids a calendar holds, held or may not take.
//
// Every calendar carries the settings the whole instance carried up to 0.20.x (same field names, so
// the card's tiers and the runtime's config reader work on one calendar record unchanged), plus its
// name and its id — the folder it publishes under. The id rule follows the fleet's device-id scheme:
// WHERE the calendar applies and WHICH holidays it holds, never the display name.
import { HOLIDAY_TYPES, readStringArray } from "./calendar-settings";

/** The `native` key holding the calendar list. */
export const CALENDAR_LIST_KEY = "calendars";

/** The uid the manifest default and the update migration give the first calendar. */
export const FIRST_CALENDAR_UID = "c1";

/**
 * The calendar list of a `native` record, or `null` when the key holds no list at all — a damaged
 * setting, on which nothing is created, moved or deleted. Entries that are not plain objects are
 * dropped.
 *
 * @param native the instance's `native` record
 * @returns the calendar records in list order, or null
 */
export function readCalendarList(native: Record<string, unknown>): Record<string, unknown>[] | null {
  const list = native[CALENDAR_LIST_KEY];
  if (!Array.isArray(list)) {
    return null;
  }
  return list.filter(isCalendarRecord);
}

/**
 * Whether an entry of the list is a calendar record at all.
 *
 * @param entry the entry
 * @returns true for a plain object
 */
function isCalendarRecord(entry: unknown): entry is Record<string, unknown> {
  return !!entry && typeof entry === "object" && !Array.isArray(entry);
}

/** What is wrong with a stored calendar list. */
export interface ListDamage {
  /**
   * `list`: the setting holds no list; `entry`: an entry is no calendar; `uid`: a calendar has no uid; `twice`: it
   * shares its uid with another one.
   */
  kind: "list" | "entry" | "uid" | "twice";
  /** From 1: the place among all entries for `entry`, among the calendars else (as the card and the run count); 0 for `list`. */
  position: number;
}

/**
 * What only an edit by hand leaves behind: no list, an entry that is no calendar, a calendar without a uid
 * or with the uid of another one. As long as there is any, nobody knows which folder belongs to a calendar
 * of the list, so no folder is deleted (design decision 24); the card repairs it.
 *
 * @param native the instance's `native` record
 * @returns each damage, none for a healthy list
 */
export function listDamage(native: Record<string, unknown>): ListDamage[] {
  const list = native[CALENDAR_LIST_KEY];
  if (!Array.isArray(list)) {
    return [{ kind: "list", position: 0 }];
  }
  const entries = list.flatMap((entry: unknown, i): ListDamage[] =>
    isCalendarRecord(entry) ? [] : [{ kind: "entry", position: i + 1 }],
  );
  const uids = list.filter(isCalendarRecord).map(uidOf);
  const calendars = uids.flatMap((uid, i): ListDamage[] => {
    if (!uid) {
      return [{ kind: "uid", position: i + 1 }];
    }
    return isHeldTwice(uids, uid) ? [{ kind: "twice", position: i + 1 }] : [];
  });
  return [...entries, ...calendars];
}

/**
 * The stored uid of a calendar.
 *
 * @param calendar the calendar record
 * @returns the uid, "" for none
 */
function uidOf(calendar: Record<string, unknown>): string {
  return typeof calendar.uid === "string" ? calendar.uid : "";
}

/**
 * Whether more than one calendar holds a uid.
 *
 * @param uids the uids of the list
 * @param uid the uid
 * @returns true when it stands there twice
 */
function isHeldTwice(uids: readonly string[], uid: string): boolean {
  return uids.indexOf(uid) !== uids.lastIndexOf(uid);
}

/**
 * The settings of a new calendar, as the single-calendar card started out: no country (the system
 * country applies), only the default types, no excludes, no bridge days.
 *
 * @returns the location and holiday fields of a fresh calendar
 */
export function freshCalendarFields(): Record<string, unknown> {
  const fields: Record<string, unknown> = { country: "", state: "", region: "" };
  for (const t of HOLIDAY_TYPES) {
    fields[t.flag] = t.defaultOn;
  }
  fields.excludeHolidays = [];
  fields.includeBridgeDays = false;
  return fields;
}

/** A valid calendar id: lower-case letters and digits in hyphen-separated groups. */
const CALENDAR_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Whether a value is a usable calendar id (a folder name in the object tree).
 *
 * @param id the stored id
 * @returns true for a valid id
 */
export function isCalendarId(id: unknown): id is string {
  return typeof id === "string" && CALENDAR_ID.test(id);
}

/** The key of a calendar record that holds the ids it was saved with before the current one. */
export const FORMER_IDS_KEY = "formerIds";

/**
 * The ids a calendar had before. A damaged note counts as none.
 *
 * @param calendar the calendar record
 * @returns the valid ids, in the order they were given up
 */
export function formerIds(calendar: Record<string, unknown>): string[] {
  return readStringArray(calendar, FORMER_IDS_KEY).filter(isCalendarId);
}

/** The key of a calendar record that says whose its id is: `false` once the user typed it, else the adapter builds it. */
export const ID_AUTO_KEY = "idAuto";

/**
 * Whether the folder name of a calendar is the user's own — then it stays whatever else changes. A record
 * without the mark has an automatic one, so has the calendar an update takes over from 0.20.x.
 *
 * @param calendar the calendar record
 * @returns true for the user's own folder name
 */
export function hasOwnId(calendar: Record<string, unknown>): boolean {
  return calendar[ID_AUTO_KEY] === false;
}

/**
 * The channels 0.20.x had directly below the instance. No calendar gets one of these ids: its folder would stand
 * where the old tree still waits for its move into the first calendar's folder.
 */
export const OLD_ROOT_CHANNELS: readonly string[] = ["today", "yesterday", "tomorrow", "dayAfterTomorrow", "next"];

/**
 * The ids that are taken for a calendar: the channels of the old tree ({@link OLD_ROOT_CHANNELS}) and what every
 * other calendar of the list holds or held before — the card
 * notes the saved id as soon as an edit leaves it. A moved datapoint goes on recording under its first id, so a
 * second calendar at that id would write into the same series, and deleting it would delete both. The rule reads no
 * recording and always holds. A calendar that left the list takes nothing any more.
 *
 * @param list the calendars
 * @param index the calendar the ids are taken for, -1 for a new one
 * @returns the taken ids
 */
export function takenIds(list: readonly Record<string, unknown>[], index: number): Set<string> {
  const others = list.filter((_c, i) => i !== index);
  return new Set([...others.flatMap(c => [c.id, ...formerIds(c)]).filter(isCalendarId), ...OLD_ROOT_CHANNELS]);
}

/** A calendar of the list as the tree sees it. */
export interface TreeCalendar {
  /** The calendar's uid ("" for none, and for one that another calendar holds too: neither owns a folder). */
  uid: string;
  /** The calendar's id ("" when it holds none). */
  id: string;
  /** Whether the run publishes it: a valid id that no calendar before it holds. */
  usable: boolean;
  /** The ids it had before ({@link formerIds}). */
  former: readonly string[];
}

/**
 * The calendars of a list as the tree sees them: a calendar is published when its id is valid and
 * no calendar before it in the list holds the same id.
 *
 * @param list the calendar records in list order
 * @returns uid, id and whether it is published, in list order
 */
export function treeCalendars(list: readonly Record<string, unknown>[]): TreeCalendar[] {
  const seen = new Set<string>();
  const uids = list.map(uidOf);
  return list.map((c, i) => {
    const id = typeof c.id === "string" ? c.id : "";
    const usable = isCalendarId(id) && !seen.has(id);
    if (usable) {
      seen.add(id);
    }
    return { uid: isHeldTwice(uids, uids[i]) ? "" : uids[i], id, usable, former: formerIds(c) };
  });
}
