// The day list the runtime publishes and the card previews: type filter, excludes, multi-day holidays, the
// same-date collision rule and the bridge days, over a three-year window.
import { BRIDGE_TRIGGER_TYPES, detectBridgeKeys, weekendDays } from "./bridge-days";
import { expandHolidayDays, isFullDay, shiftKey, type SourceHoliday } from "./calendar-days";
import { typeRank } from "./calendar-settings";
import { currentExcludes, substituteBases, toHolidayId } from "./holiday-ids";
import { bridgeDayName, pickHolidayLanguages } from "./holiday-names";

/** The three properties that decide which holiday survives when two land on the same date. */
export interface HolidayRanking {
  /** The date-holidays type. */
  type: string;
  /** date-holidays marks a holiday moved off a weekend with `substitute: true`. */
  substitute?: boolean;
  /** The holiday id ({@link toHolidayId}). */
  id: string;
}

/**
 * Does `candidate` displace `incumbent` on a date both claim?
 *
 * Three rules, applied in order — all three are total, so the outcome never depends on the order
 * date-holidays happens to emit its holidays in (which is what happened until v0.15.1: measured
 * over 2025-2027 against date-holidays 3.36.1, 77 collisions in 42 countries were decided by emit
 * order alone, so a library update could silently swap the published name):
 *
 * 1. **Type priority** — public beats bank beats school beats optional beats observance.
 * 2. **A real holiday beats a substitute** — where a moved day lands on another holiday, the day
 *    that genuinely belongs there is the one worth reporting (AL, KZ, SZ, TW, VI).
 * 3. **The smaller id wins** — arbitrary but stable and language-independent, for the remaining
 *    case of two substitutes on one date (AG, AI, AL, KR, TT).
 *
 * @param candidate the newly seen holiday
 * @param incumbent the holiday already held for that date
 * @returns true when the candidate should replace the incumbent
 */
export function beats(candidate: HolidayRanking, incumbent: HolidayRanking): boolean {
  const rank = typeRank(candidate.type) - typeRank(incumbent.type);
  if (rank !== 0) {
    return rank < 0;
  }
  const candidateIsSubstitute = candidate.substitute === true;
  const incumbentIsSubstitute = incumbent.substitute === true;
  if (candidateIsSubstitute !== incumbentIsSubstitute) {
    return incumbentIsSubstitute;
  }
  return candidate.id < incumbent.id;
}

/** One calendar day of the result. */
export interface HolidayDay extends HolidayRanking {
  /** Calendar date YYYY-MM-DD. */
  date: string;
  /** The name to publish. */
  name: string;
  /** The date-holidays type, or "bridge". */
  type: string;
  /** The holiday occurrence the day belongs to (`<id>@<first day>`) — tells "the same holiday, next day" apart. */
  occurrence: string;
  /** False for a part-day holiday (see {@link isFullDay}). */
  fullDay: boolean;
}

/**
 * The holiday days of a scope: type filter → exclude (an excluded holiday takes its substitutes
 * along, see {@link substituteBases}) → every day of a multi-day holiday → the same-date collision
 * rule {@link beats}. The runtime and the card's preview both build their list here, so the
 * preview cannot drift from what gets published.
 *
 * @param raws every holiday of the scope in the evaluated window, all types
 * @param options the enabled types and the excluded ids
 * @param options.types the enabled holiday types
 * @param options.excludes the excluded holiday ids
 * @returns the days, keyed by calendar date
 */
export function buildDayMap(
  raws: readonly SourceHoliday[],
  options: { types: readonly string[]; excludes: readonly string[] },
): Map<string, HolidayDay> {
  const excluded = new Set(options.excludes);
  const bases = substituteBases(raws);
  const days = new Map<string, HolidayDay>();
  for (const h of raws) {
    if (!options.types.includes(h.type)) {
      continue;
    }
    const id = toHolidayId(h.name, h.rule);
    const base = bases.get(id);
    if (excluded.has(id) || (base !== undefined && excluded.has(base))) {
      continue;
    }
    const keys = expandHolidayDays(h);
    const occurrence = `${id}@${keys[0]}`;
    const fullDay = isFullDay(h);
    keys.forEach((date, i) => {
      const candidate: HolidayDay = {
        date,
        name: h.name,
        type: h.type,
        id,
        substitute: h.substitute,
        occurrence,
        // A follow-up day of a multi-day holiday is a whole day off by construction (noon rule).
        fullDay: i > 0 || fullDay,
      };
      const existing = days.get(date);
      if (!existing || beats(candidate, existing)) {
        days.set(date, candidate);
      }
    });
  }
  return days;
}

/**
 * Add the bridge days of `years` to a day list. The holiday keys are taken once, before the first
 * bridge is added, so a bridge day never starts another one — across the year boundary as well.
 *
 * @param days the holiday days (changed in place)
 * @param years the years whose holidays may start a bridge day
 * @param weekend the country's weekend days
 * @param name the bridge-day name to publish
 */
export function addBridgeDays(
  days: Map<string, HolidayDay>,
  years: readonly number[],
  weekend: readonly number[],
  name: string,
): void {
  const holidayKeys = new Set(days.keys());
  const triggers = [...days.values()].filter(d => d.fullDay && BRIDGE_TRIGGER_TYPES.includes(d.type)).map(d => d.date);
  for (const year of years) {
    for (const key of detectBridgeKeys(holidayKeys, triggers, year, weekend)) {
      if (!days.has(key)) {
        days.set(key, {
          date: key,
          name,
          type: "bridge",
          id: `bridge_${key}`,
          occurrence: `bridge@${key}`,
          fullDay: true,
        });
      }
    }
  }
}

/** What a scope's day list is built from: the holidays of one year, all types. */
export interface HolidaySource {
  /**
   * The holidays of a year (date-holidays `getHolidays`).
   *
   * @param year the year
   */
  getHolidays(year: number): SourceHoliday[] | undefined;
}

/** A {@link HolidaySource} whose names can be asked for in a language (a date-holidays instance). */
export interface LocalizedHolidaySource extends HolidaySource {
  /** The languages the country's data carries (date-holidays `getLanguages`). */
  getLanguages(): string[];
  /**
   * The languages the names come in from now on (date-holidays `setLanguages`).
   *
   * @param languages the languages, most preferred first
   */
  setLanguages(languages: string[]): unknown;
}

/**
 * Every holiday of a scope in the window a day list is built from: the year before, the year and the year after.
 *
 * @param source the scope's holidays, per year
 * @param year the reference year
 * @returns the window's years and its holidays, all types
 */
export function scopeHolidays(source: HolidaySource, year: number): { years: number[]; raws: SourceHoliday[] } {
  const years = [year - 1, year, year + 1];
  return { years, raws: years.flatMap(y => source.getHolidays(y) ?? []) };
}

/**
 * The days the runtime publishes around `year` — the runtime's result and the card's preview are
 * built HERE, with the same window and the same steps: the holidays of the year before, the year and
 * the year after (a multi-day holiday and a bridge day cross the year boundary), the day list
 * ({@link buildDayMap}) and, when enabled, the bridge days of the country's weekend. The names come out
 * in the system language on both sides: the holidays' as the country's data carries them
 * ({@link pickHolidayLanguages}), the bridge day's in the adapter's own text, which exists in all eleven
 * languages ({@link bridgeDayName}) — a German system with a US scope gets "Brückentag" (audit S1).
 *
 * @param source the scope's holidays, per year; it keeps the languages set here
 * @param year the reference year
 * @param options the enabled types, the excluded ids, the bridge-day switch, the country (weekend), the system language
 * @param options.types the enabled holiday types
 * @param options.excludes the excluded holiday ids
 * @param options.bridgeDays whether bridge days are added
 * @param options.country the country code (its weekend)
 * @param options.systemLanguage the ioBroker system language
 * @param options.otherAreaRules rule ids of the other areas ({@link currentExcludes}); without it the excluded
 *   ids are taken as they are
 * @returns the days keyed by calendar date, every raw holiday of the window, the window's years, and the
 *   excludes under the ids the data carries today
 */
export function buildScopeDays(
  source: LocalizedHolidaySource,
  year: number,
  options: {
    types: readonly string[];
    excludes: readonly string[];
    bridgeDays: boolean;
    country: string;
    systemLanguage: string;
    otherAreaRules?: () => ReadonlySet<string>;
  },
): { days: Map<string, HolidayDay>; raws: SourceHoliday[]; years: number[]; excludes: readonly string[] } {
  source.setLanguages(pickHolidayLanguages(options.systemLanguage, source.getLanguages()));
  const { years, raws } = scopeHolidays(source, year);
  const excludes = options.otherAreaRules
    ? currentExcludes(options.excludes, raws, options.otherAreaRules)
    : options.excludes;
  const days = buildDayMap(raws, { types: options.types, excludes });
  if (options.bridgeDays) {
    addBridgeDays(days, years, weekendDays(options.country), bridgeDayName(options.systemLanguage));
  }
  return { days, raws, years, excludes };
}

/** The holidays among the days the adapter publishes on one day, by channel; undefined for a day that is none. */
export type PublishedDays = Record<
  "yesterday" | "today" | "tomorrow" | "dayAfterTomorrow" | "next",
  HolidayDay | undefined
>;

/**
 * Which days of a day list the adapter publishes today — the runtime writes them, the card's preview
 * shows them even when they lie in another year. `next` is the next holiday DAY after today: a
 * multi-day holiday running today counts with its next day too — nothing is skipped (krobi
 * 2026-10-02): RU on 3 January gives "New Year Holiday" on 4 January.
 *
 * @param days the day list ({@link buildScopeDays})
 * @param todayKey today's calendar key
 * @returns the holidays among them
 */
export function publishedDays(days: ReadonlyMap<string, HolidayDay>, todayKey: string): PublishedDays {
  let next: HolidayDay | undefined;
  for (const day of days.values()) {
    if (day.date > todayKey && (!next || day.date < next.date)) {
      next = day;
    }
  }
  return {
    yesterday: days.get(shiftKey(todayKey, -1)),
    today: days.get(todayKey),
    tomorrow: days.get(shiftKey(todayKey, 1)),
    dayAfterTomorrow: days.get(shiftKey(todayKey, 2)),
    next,
  };
}
