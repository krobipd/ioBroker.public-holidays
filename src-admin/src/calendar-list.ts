import {
  type AreaNameSource,
  CALENDAR_LIST_KEY,
  calendarSlug,
  type CalendarScope,
  enabledTypeKeys,
  type FolderMove,
  FORMER_IDS_KEY,
  formerIds,
  freshCalendarFields,
  hasOwnId,
  ID_AUTO_KEY,
  isCalendarId,
  listDamage,
  planFolders,
  sharesRecording,
  readTrimmed,
  standardIdOf,
  standardNameOf,
  takenIds,
  treeCalendars,
  uniqueCalendarId,
} from "../../src/lib/holiday-shared.js";
// The same resolution of a stored country the runtime applies (both admin lists).
import { resolveCountryName } from "../../src/lib/country-codes.js";

// The calendar list as the card edits it — pure functions on the stored records, so every list
// operation is testable without a page. Every operation returns a NEW list; the card writes it in
// one whole-record write (K14).

/** One stored calendar: its location and holiday fields plus uid, name and id (each with its auto flag). */
export type CalendarRecord = Record<string, unknown>;

/** What the standard name and id are built from besides the calendar itself. */
export interface NamingContext {
  /** The system country as a code, "" when it does not resolve. */
  systemCountry: string;
  /** The system language — the runtime names folders in it. */
  language: string;
  /** The card's date-holidays. */
  source: AreaNameSource;
  /** The country codes the card's date-holidays has data for. */
  supported: ReadonlySet<string>;
}

/**
 * Where a calendar applies and which holidays it holds, the stored country resolved like the runtime
 * resolves it.
 *
 * @param cal the calendar
 * @param ctx system country and date-holidays
 * @returns its scope
 */
export function scopeOf(cal: CalendarRecord, ctx: NamingContext): CalendarScope {
  const stored = readTrimmed(cal, "country");
  return {
    country: stored ? resolveCountryName(stored, ctx.supported).code || stored : "",
    systemCountry: ctx.systemCountry,
    state: readTrimmed(cal, "state"),
    region: readTrimmed(cal, "region"),
    types: enabledTypeKeys(flag => cal[flag]),
  };
}

/**
 * The standard name of a calendar in the system language.
 *
 * @param cal the calendar
 * @param ctx system country, language and date-holidays
 * @returns the name
 */
export function standardName(cal: CalendarRecord, ctx: NamingContext): string {
  return standardNameOf(scopeOf(cal, ctx), ctx.language, ctx.source);
}

/**
 * The name the folder carries: the stored one, else the standard name — what the runtime writes.
 *
 * @param cal the calendar
 * @param ctx system country, language and date-holidays
 * @returns the name
 */
export function displayName(cal: CalendarRecord, ctx: NamingContext): string {
  return readTrimmed(cal, "name") || standardName(cal, ctx);
}

/**
 * Whether another calendar holds an id right now — what the list cannot be saved with.
 *
 * @param list the calendars
 * @param index the calendar that is not asked
 * @param id the id
 * @returns true when a second calendar holds it
 */
function heldByAnother(list: readonly CalendarRecord[], index: number, id: string): boolean {
  return list.some((c, i) => i !== index && c.id === id);
}

/**
 * The calendar as saved.
 *
 * @param cal the calendar
 * @param original the calendars as saved
 * @returns its saved record, undefined for a new one
 */
function savedOf(cal: CalendarRecord, original: readonly CalendarRecord[]): CalendarRecord | undefined {
  return typeof cal.uid === "string" ? original.find(c => c.uid === cal.uid) : undefined;
}

/**
 * The calendar with the note of the ids it had before: what was saved, never what the edit passed through on
 * the way. Back at its saved id the note is the saved one again, whatever it holds — an edit undone changes
 * nothing. The saved id of a calendar that never got a folder there (another one holds it) is not noted.
 *
 * @param cal the calendar with its new id
 * @param original the calendars as saved
 * @returns the calendar with its note
 */
function withFormerIds(cal: CalendarRecord, original: readonly CalendarRecord[]): CalendarRecord {
  const saved = savedOf(cal, original);
  if (!saved) {
    return cal;
  }
  const had = treeCalendars(original)[original.indexOf(saved)].usable;
  if (cal.id !== saved.id && had) {
    const former = [...formerIds(saved), saved.id as string].filter(id => id !== cal.id);
    return { ...cal, [FORMER_IDS_KEY]: Array.from(new Set(former)) };
  }
  const { [FORMER_IDS_KEY]: _dropped, ...rest } = cal;
  return FORMER_IDS_KEY in saved ? { ...cal, [FORMER_IDS_KEY]: saved[FORMER_IDS_KEY] } : rest;
}

/**
 * The standard id of a calendar — where it applies and which holidays it holds.
 *
 * @param cal the calendar
 * @param ctx system country and date-holidays
 * @returns the id, before another calendar's claim adds a number
 */
function standardId(cal: CalendarRecord, ctx: NamingContext): string {
  return standardIdOf(scopeOf(cal, ctx), ctx.source);
}

/**
 * The id the adapter builds from location and types. On the location and types the calendar was saved with,
 * it is the saved one: an edit undone moves nothing. Not when that one was the user's own — it would come
 * back as an automatic one.
 *
 * @param list the calendars
 * @param index the calendar
 * @param original the calendars as saved
 * @param ctx system country and date-holidays
 * @returns the id
 */
function automaticId(
  list: readonly CalendarRecord[],
  index: number,
  original: readonly CalendarRecord[],
  ctx: NamingContext,
): string {
  const cal = list[index];
  const base = standardId(cal, ctx);
  const saved = savedOf(cal, original);
  if (
    saved &&
    !hasOwnId(saved) &&
    isCalendarId(saved.id) &&
    !heldByAnother(list, index, saved.id) &&
    standardId(saved, ctx) === base
  ) {
    return saved.id;
  }
  return uniqueCalendarId(base, takenIds(list, index));
}

/**
 * The calendar without the mark of the user's own id — the adapter builds it again.
 *
 * @param cal the calendar
 * @returns the calendar, its id unchanged
 */
function withAutomaticId(cal: CalendarRecord): CalendarRecord {
  const { [ID_AUTO_KEY]: _dropped, ...rest } = cal;
  return rest;
}

/**
 * The id after a change of the settings. One the user typed always stays (krobi 2026-12-25 18:58,
 * {@link setCalendarId}). An automatic one is built from location and types, and only when those change —
 * bridge days, excludes and the name leave the folder where it is, so a `-2` stays even when its twin is gone.
 * An id that cannot be saved stays as it is, too, until location or types change or the button builds a new one.
 *
 * @param list the calendars, the changed one already changed
 * @param index the calendar that changed
 * @param before the calendar before the change
 * @param original the calendars as saved
 * @param ctx system country and date-holidays
 * @returns the id
 */
function followingId(
  list: readonly CalendarRecord[],
  index: number,
  before: CalendarRecord,
  original: readonly CalendarRecord[],
  ctx: NamingContext,
): unknown {
  const cal = list[index];
  if (hasOwnId(cal) || standardId(cal, ctx) === standardId(before, ctx)) {
    return cal.id;
  }
  return automaticId(list, index, original, ctx);
}

/**
 * Change settings of one calendar — id and name follow while they are automatic.
 *
 * @param list the calendars
 * @param index the calendar
 * @param patch the changed fields
 * @param original the calendars as saved
 * @param ctx system country, language and date-holidays
 * @returns the new list
 */
export function patchCalendar(
  list: readonly CalendarRecord[],
  index: number,
  patch: CalendarRecord,
  original: readonly CalendarRecord[],
  ctx: NamingContext,
): CalendarRecord[] {
  const next = list.map(c => ({ ...c }));
  next[index] = { ...next[index], ...patch };
  next[index].id = followingId(next, index, list[index], original, ctx);
  next[index] = withFormerIds(next[index], original);
  if (next[index].nameAuto === true) {
    const name = standardName(next[index], ctx);
    const saved = savedOf(next[index], original);
    // the saved name while it still says the same: an update leaves an automatic name empty, and filling it in is no edit
    next[index].name = saved?.nameAuto === true && standardName(saved, ctx) === name ? saved.name : name;
  }
  return next;
}

/**
 * A new id for a calendar whose id cannot be saved — only a list edited by hand in the instance
 * object can hold one, never the card. The new one is an automatic one; opening the page never writes it (K15).
 *
 * @param list the calendars
 * @param index the calendar
 * @param original the calendars as saved
 * @param ctx system country and date-holidays
 * @returns the new list
 */
export function rebuildCalendarId(
  list: readonly CalendarRecord[],
  index: number,
  original: readonly CalendarRecord[],
  ctx: NamingContext,
): CalendarRecord[] {
  const next = list.map(c => ({ ...c }));
  next[index].id = uniqueCalendarId(standardId(next[index], ctx), takenIds(next, index));
  next[index] = withFormerIds(withAutomaticId(next[index]), original);
  return next;
}

/**
 * The user types a folder name — from then on it is the user's own and stays, until the field is emptied: then the
 * adapter builds it again. The text is made into an id; one that is taken gets the next free number.
 *
 * @param list the calendars
 * @param index the calendar
 * @param text what the field holds
 * @param original the calendars as saved
 * @param ctx system country and date-holidays
 * @returns the new list
 */
export function setCalendarId(
  list: readonly CalendarRecord[],
  index: number,
  text: string,
  original: readonly CalendarRecord[],
  ctx: NamingContext,
): CalendarRecord[] {
  const next = list.map(c => ({ ...c }));
  const wanted = calendarSlug(text);
  const cal = wanted
    ? { ...next[index], id: uniqueCalendarId(wanted, takenIds(next, index)), [ID_AUTO_KEY]: false }
    : { ...withAutomaticId(next[index]), id: automaticId(next, index, original, ctx) };
  next[index] = withFormerIds(cal, original);
  return next;
}

/**
 * The user types a name — from then on it is his and stays.
 *
 * @param list the calendars
 * @param index the calendar
 * @param text what the field holds
 * @returns the new list
 */
export function setCalendarName(list: readonly CalendarRecord[], index: number, text: string): CalendarRecord[] {
  return list.map((c, i) => (i === index ? { ...c, name: text, nameAuto: false } : { ...c }));
}

/**
 * A uid that was never given before: the time plus a random part. The folder of a deleted calendar can stand
 * in the tree long after the list forgot its uid (the deletion options keep what is recorded), and a new
 * calendar with that uid would take it over with its recording — so no uid is counted up from the list.
 * `c1` is given only by the manifest default and the takeover of 0.20.x. (`crypto.randomUUID` does not exist
 * on an admin page opened over http.)
 *
 * @param list the calendars
 * @param original the calendars as saved
 * @returns the uid
 */
export function nextUid(list: readonly CalendarRecord[], original: readonly CalendarRecord[]): string {
  const taken = new Set([...list, ...original].map(c => c.uid));
  for (;;) {
    const random = Math.floor(Math.random() * 36 ** 6);
    const uid = `c${Date.now().toString(36)}${random.toString(36).padStart(6, "0")}`;
    if (!taken.has(uid)) {
      return uid;
    }
  }
}

/**
 * The list with a new uid for every calendar that has none or shares it with another one — only a list
 * edited by hand holds such a calendar. Of two with one uid both get a new one: nobody can tell which of
 * them the folder belongs to, and a calendar without a folder of its own takes the one at its id.
 *
 * @param list the calendars
 * @returns the new list
 */
export function repairUids(list: readonly CalendarRecord[]): CalendarRecord[] {
  const next = list.map(c => ({ ...c }));
  for (const { position } of listDamage({ [CALENDAR_LIST_KEY]: list })) {
    next[position - 1].uid = nextUid(next, list);
  }
  return next;
}

/**
 * A new calendar at the end of the list, as the single-calendar card started out — no country (the
 * system country applies), the default types — with the standard name and id.
 *
 * @param list the calendars
 * @param original the calendars as saved
 * @param ctx system country, language and date-holidays
 * @returns the new list
 */
export function addCalendar(
  list: readonly CalendarRecord[],
  original: readonly CalendarRecord[],
  ctx: NamingContext,
): CalendarRecord[] {
  const fresh: CalendarRecord = { uid: nextUid(list, original), name: "", nameAuto: true, ...freshCalendarFields() };
  fresh.name = standardName(fresh, ctx);
  fresh.id = uniqueCalendarId(standardId(fresh, ctx), takenIds(list, -1));
  return [...list.map(c => ({ ...c })), fresh];
}

/**
 * A copy below the calendar with all its settings: the name gets the suffix (and is the user's from
 * then on), the id is an automatic one again: the standard id of the same location and types with the
 * next free number — never built from the copied id, so a copy of `de-by-public-2` is `de-by-public-3`,
 * not `de-by-public-2-2`.
 *
 * @param list the calendars
 * @param index the calendar copied
 * @param original the calendars as saved
 * @param name the copy's name
 * @param ctx system country and date-holidays
 * @returns the new list
 */
export function copyCalendar(
  list: readonly CalendarRecord[],
  index: number,
  original: readonly CalendarRecord[],
  name: string,
  ctx: NamingContext,
): CalendarRecord[] {
  const { [FORMER_IDS_KEY]: _notCopied, ...source } = JSON.parse(JSON.stringify(list[index])) as CalendarRecord;
  const copy = {
    ...withAutomaticId(source),
    uid: nextUid(list, original),
    name,
    nameAuto: false,
    id: uniqueCalendarId(standardId(source, ctx), takenIds(list, -1)),
  };
  const next = list.map(c => ({ ...c }));
  next.splice(index + 1, 0, copy);
  return next;
}

/**
 * The list without the calendar — effective only on saving, like every list in the admin.
 *
 * @param list the calendars
 * @param index the calendar
 * @returns the new list
 */
export function removeCalendar(list: readonly CalendarRecord[], index: number): CalendarRecord[] {
  return list.filter((_c, i) => i !== index).map(c => ({ ...c }));
}

/**
 * The calendar one place up or down — the order of the list only.
 *
 * @param list the calendars
 * @param index the calendar
 * @param delta -1 up, +1 down
 * @returns the new list, unchanged at either end
 */
export function moveCalendar(list: readonly CalendarRecord[], index: number, delta: -1 | 1): CalendarRecord[] {
  const next = list.map(c => ({ ...c }));
  const to = index + delta;
  if (to < 0 || to >= next.length) {
    return next;
  }
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Why a calendar's id cannot be saved: none (or not a valid id) or held by another calendar. */
export type IdProblem = "missing" | "taken" | null;

/**
 * Whether the calendar's id can be saved.
 *
 * @param list the calendars
 * @param index the calendar
 * @returns the problem, null when the id is fine
 */
export function idProblem(list: readonly CalendarRecord[], index: number): IdProblem {
  const id = list[index].id;
  if (!isCalendarId(id)) {
    return "missing";
  }
  return heldByAnother(list, index, id) ? "taken" : null;
}

/** A folder that moves on saving — the run's move (holiday-shared.ts). */
export type { FolderMove };

/** A folder that goes with its calendar on saving. */
export interface FolderRemoval {
  /** The folder id. */
  id: string;
  /** The calendar's name as saved. */
  name: string;
}

/**
 * What saving changes in the object tree, by the rule the run applies (`planFolders`): each saved
 * calendar's folder follows its uid — it moves to the calendar's new id, or goes with a deleted
 * calendar unless a calendar without a folder of its own takes its id and may go on with it, or a calendar
 * that stays may record into the same series (`sharesRecording`); a calendar whose id cannot be saved moves
 * nothing yet.
 *
 * @param original the calendars as saved
 * @param list the calendars as edited
 * @returns the moves and removals
 */
export function treeChanges(
  original: readonly CalendarRecord[],
  list: readonly CalendarRecord[],
): { moves: FolderMove[]; removals: FolderRemoval[] } {
  const folders = treeCalendars(original)
    .filter(c => c.usable)
    .map(({ id, uid, former }) => ({ id, uid, former }));
  const { moves, removals } = planFolders(folders, treeCalendars(list));
  return {
    moves,
    removals: removals
      .filter(id => !sharesRecording(id, folders, removals))
      .map(id => ({ id, name: readTrimmed(original.find(c => c.id === id) ?? {}, "name") })),
  };
}
