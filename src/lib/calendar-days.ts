// Calendar days: their keys (`YYYY-MM-DD`, local time), the two ways a person reads them, and the days a holiday
// of date-holidays covers.

/** One day in milliseconds. */
export const DAY_MS = 86400000;

/**
 * Shift a `YYYY-MM-DD` key by whole days, staying on local calendar dates. Parsing with an explicit
 * `T00:00:00` (never the bare key, which JS reads as UTC) keeps the weekday correct in
 * negative-UTC zones.
 *
 * @param dateKey the calendar key to shift
 * @param days whole days to add (may be negative)
 * @returns the shifted calendar key
 */
export function shiftKey(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

/**
 * The local calendar key of a date — the one place a key is formatted.
 *
 * @param date the date
 * @returns YYYY-MM-DD in local time
 */
export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Whole calendar days from one key to another. Local midnight to local midnight is not a whole
 * multiple of 24 h across a DST switch — rounding turns the 23 h / 25 h day back into the calendar
 * distance.
 *
 * @param fromKey the earlier calendar key
 * @param toKey the later calendar key
 * @returns the number of days between them
 */
export function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((new Date(`${toKey}T00:00:00`).getTime() - new Date(`${fromKey}T00:00:00`).getTime()) / DAY_MS);
}

/**
 * Render a calendar key (YYYY-MM-DD) in the system's configured date display format
 * ("DD.MM.YYYY" → "26.10.2026") for human-facing text. The machine-facing `next.date` state keeps
 * the ISO form — scripts and comparisons rely on it. An empty/unrecognized format (or a malformed
 * key) returns the key unchanged.
 *
 * @param dateKey the ISO calendar date (YYYY-MM-DD)
 * @param dateFormat the system date format using DD / MM / YYYY (or YY) tokens
 * @returns the formatted date, or the untouched key when formatting is not possible
 */
export function formatDateForDisplay(dateKey: string, dateFormat: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m || !dateFormat.includes("DD") || !dateFormat.includes("MM") || !/Y{2,4}/.test(dateFormat)) {
    return dateKey;
  }
  const [, year, month, day] = m;
  return dateFormat.replace("YYYY", year).replace("YY", year.slice(-2)).replace("MM", month).replace("DD", day);
}

/**
 * Day and month of a calendar key in the order of the system date format, without the year — the
 * card's chips ("14.05." for DD.MM.YYYY, "05/14" for MM/DD/YYYY). Falls back to "DD.MM.".
 *
 * @param dateKey the ISO calendar date (YYYY-MM-DD)
 * @param dateFormat the system date format
 * @returns the short day label
 */
export function formatDayMonth(dateKey: string, dateFormat: string): string {
  const [, month, day] = dateKey.split("-");
  if (!month || !day) {
    return dateKey;
  }
  const dd = dateFormat.indexOf("DD");
  const mm = dateFormat.indexOf("MM");
  if (dd === -1 || mm === -1) {
    return `${day}.${month}.`;
  }
  const between = dateFormat.slice(Math.min(dd, mm) + 2, Math.max(dd, mm));
  const separator = between || ".";
  return dd < mm ? `${day}${separator}${month}${separator === "." ? "." : ""}` : `${month}${separator}${day}`;
}

/** A holiday as date-holidays hands it over — only the fields the day list reads. */
export interface SourceHoliday {
  /** Local start as "YYYY-MM-DD hh:mm:ss", with " -hhmm" when it begins on the eve. */
  date: string;
  /** Start instant (date-holidays computes it in the country's time zone). */
  start?: Date;
  /** End instant, exclusive. */
  end?: Date;
  /** The name in the languages set on the instance. */
  name: string;
  /** The date-holidays type. */
  type: string;
  /** The calculation rule the id is derived from. */
  rule?: string;
  /** date-holidays sets this on a holiday that was moved off a weekend. */
  substitute?: boolean;
}

const NOON_MS = 43200000;

const DATE_TIME = /^\d{4}-\d{2}-\d{2} (\d{2}):(\d{2}):(\d{2})(?: ([+-])(\d{2})(\d{2}))?/;

/**
 * The local time a holiday starts at on its first day, in ms after midnight, and the offset of an
 * eve start. `null` when the date string carries no time (defensive — date-holidays always does).
 *
 * @param date the date-holidays date string
 */
function startClock(date: string): { timeMs: number; eveMs: number } | null {
  const m = DATE_TIME.exec(date);
  if (!m) {
    return null;
  }
  const timeMs = ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000;
  const offsetMs = m[4] ? (Number(m[5]) * 60 + Number(m[6])) * 60000 : 0;
  // " -0600" = the holiday starts six hours BEFORE midnight of its date (Hebrew/Hijri days begin at dusk).
  return { timeMs, eveMs: m[4] === "-" ? offsetMs : -offsetMs };
}

/**
 * Whether a holiday covers its first day from the start — it begins at local midnight or on the
 * eve. A part-day entry (DE Christmas Eve from 14:00) is a holiday, but not a day off that can
 * make the next working day a bridge day.
 *
 * @param h the holiday
 * @returns true for a whole-day holiday
 */
export function isFullDay(h: Pick<SourceHoliday, "date">): boolean {
  const clock = startClock(h.date);
  return clock === null || clock.timeMs === 0;
}

/**
 * Every calendar day a holiday covers. The first day is the calendar date date-holidays names
 * (never derived from an instant — that keeps the key time-zone-safe); every further day counts
 * when the holiday still runs at noon local time on it. date-holidays models multi-day holidays
 * as ONE entry with a duration (`01-02 P5D`, `1 Shawwal PT90H`) — until 0.17.0 only the first day
 * was reported, in 30 countries' default configuration (RU New Year holidays, KR Seollal/Chuseok,
 * VN Tết, Eid in TR/SA/EG/PK …). The eve of a Hebrew/Hijri holiday (from dusk) is not a day.
 *
 * Local midnight of the first day is `start − start time + eve offset`, noon of day k is that plus
 * k days and 12 h — pure arithmetic on the instants date-holidays computed, no time-zone library;
 * a daylight-saving switch moves it by an hour, which noon absorbs.
 *
 * @param h the holiday
 * @returns the calendar keys, first day first
 */
export function expandHolidayDays(h: Pick<SourceHoliday, "date" | "start" | "end">): string[] {
  const first = h.date.substring(0, 10);
  const keys = [first];
  const clock = startClock(h.date);
  if (!clock || !(h.start instanceof Date) || !(h.end instanceof Date)) {
    return keys;
  }
  const midnight = h.start.getTime() - clock.timeMs + clock.eveMs;
  const end = h.end.getTime();
  // 60 days is far beyond any holiday date-holidays carries (the longest are school holidays, 27 days in
  // AU-VIC, measured on 3.40.1 over all 634 scopes) — a guard against a malformed duration, not a limit
  // anyone reaches.
  for (let k = 1; k < 60 && midnight + k * DAY_MS + NOON_MS < end; k++) {
    keys.push(shiftKey(first, k));
  }
  return keys;
}
