import type { SkippedCalendar } from "./calendars";
import type { CountryResolution } from "./country-codes";
import type { ScopeIssue } from "./holiday-engine";
import { formatDateForDisplay, type ListDamage } from "./holiday-shared";
import { oneLine } from "./log-text";
import type { AdapterConfig, ComputedHolidays } from "./types";

// The texts a run writes to the log — pure functions of what the run found, so every wording is
// testable without an adapter. Every value that comes from outside (a configured code, a system
// setting, a holiday name) goes through oneLine: it cannot forge an extra log line.

/**
 * Why the ioBroker system country could not be used.
 *
 * @param reason why the resolution failed
 * @param name the stored system country
 * @returns the warning
 */
export function systemCountryProblemText(reason: CountryResolution["reason"], name: string): string {
  const country = oneLine(name);
  if (reason === "ambiguous") {
    return `System country '${country}' covers several countries — choose the country in the adapter settings`;
  }
  if (reason === "no-data") {
    return `System country '${country}' has no holiday data — choose a country in the adapter settings`;
  }
  return `System country '${country}' is not recognized — choose a country in the adapter settings`;
}

/**
 * The warning for a scope the holiday data does not know as configured.
 *
 * @param issue what is wrong with the scope
 * @param config the resolved adapter config
 * @returns the warning
 */
export function scopeIssueText(issue: ScopeIssue, config: AdapterConfig): string {
  const country = oneLine(config.country);
  if (issue.kind === "country") {
    return `Country '${country}' is not recognized — check the country setting`;
  }
  if (issue.kind === "unloadableCountry") {
    return `date-holidays cannot load '${country}' (library defect) — no holidays are reported for it`;
  }
  if (issue.kind === "state") {
    return `State '${oneLine(config.state)}' is unknown for ${country} — using country-level holidays`;
  }
  if (issue.kind === "region") {
    const scope = [config.country, config.state].filter(Boolean).map(oneLine).join("/");
    return `Region '${oneLine(config.region)}' is unknown for ${scope} — using broader holidays`;
  }
  return `date-holidays cannot load '${oneLine(config.region || config.state)}' (library defect) — using the broader scope's holidays`;
}

/**
 * The debug note when the host clock runs in none of the country's time zones — the days follow
 * the host clock (the daily run fires at the host's midnight); a container left on UTC while the
 * country is elsewhere shifts every day by hours. A note, not a warning: a country other than the
 * host's own is a legitimate choice.
 *
 * @param hostZone the host's time zone
 * @param country the country code
 * @param countryZones the country's time zones
 * @returns the note, or "" when the host is in one of them (or the data names none)
 */
export function hostZoneNote(hostZone: string, country: string, countryZones: readonly string[]): string {
  if (countryZones.length === 0 || countryZones.includes(hostZone)) {
    return "";
  }
  return `Host time zone ${oneLine(hostZone)} is not one of ${oneLine(country)}'s (${countryZones.join(", ")}) — days follow the host clock`;
}

/**
 * The warning for excludes that act on no holiday and are no plain leftover of another area.
 *
 * @param ids the unmatched exclude ids
 * @returns the warning
 */
export function staleExcludesText(ids: readonly string[]): string {
  return `These excluded holidays match no holiday of this calendar any more (a one-off date that has passed, a rule changed by a date-holidays update, or another location) — pick them again in the settings: ${oneLine(ids.join(", "))}`;
}

/**
 * The info line every run ends with: today and the next holiday, the date the way the user's
 * ioBroker displays dates (system.config dateFormat, e.g. "26.10.2026") — the next.date STATE stays ISO.
 *
 * @param computed the published result
 * @param dateFormat the system date format
 * @returns the line
 */
export function summaryLine(computed: ComputedHolidays, dateFormat: string): string {
  const { next, today } = computed;
  const days = next.daysUntil === 1 ? "1 day" : `${next.daysUntil} days`;
  const nextText = next.isHoliday
    ? `${oneLine(next.name)} on ${formatDateForDisplay(next.date, dateFormat)} (in ${days})`
    : "no upcoming holiday";
  return `Today: ${today.isHoliday ? oneLine(today.name) : "no holiday"}, next holiday: ${nextText}`;
}

/**
 * A line about one calendar — every warning and note of a calendar's computation names its folder,
 * so a user with several calendars sees which one it is about.
 *
 * @param id the calendar's folder id
 * @param text the line
 * @returns the line with the calendar in front
 */
export function forCalendar(id: string, text: string): string {
  return `${id}: ${text}`;
}

/**
 * The settings error when the settings hold no calendar list at all — nothing is created, moved or
 * deleted, and the start ends (failStart: error line, notification, exit code 11).
 */
export const DAMAGED_LIST_TEXT =
  "The calendar list in the settings is damaged — nothing was changed; repair it in the adapter settings, the page says what saving deletes";

/**
 * The warning for a damaged entry of the calendar list (`listDamage`).
 *
 * @param damage what is damaged
 * @returns the warning
 */
export function listDamageText(damage: ListDamage): string {
  const what =
    damage.kind === "entry"
      ? `Entry ${damage.position} of the calendar list is no calendar`
      : damage.kind === "uid"
        ? `Calendar ${damage.position} has lost its internal uid`
        : `Calendar ${damage.position} has the internal uid of another calendar`;
  return `${what} — no folder is deleted until the list is repaired in the adapter settings`;
}

/**
 * The warning for a folder whose move waits for one an earlier start left unfinished.
 *
 * @param from the folder, as full id
 * @param to where it goes
 * @returns the warning
 */
export function postponedMoveText(from: string, to: string): string {
  return `${from} is not moved to ${to} yet, an unfinished move still holds one of these ids — the next start tries again`;
}

/**
 * The warning when the whole tree of 0.20.x stays where it is.
 *
 * @param namespace the instance namespace
 * @param id the first calendar's folder id
 * @param byCalendar whether another calendar of the list lives there, else something the adapter does not know
 * @returns the warning
 */
export function legacyStaysText(namespace: string, id: string, byCalendar: boolean): string {
  const stays = `The datapoints of version 0.20 stay directly below ${namespace}`;
  return byCalendar
    ? `${stays}, another calendar of the list still lives at ${namespace}.${id}`
    : `${stays}, other datapoints already live at ${namespace}.${id} — remove them there or change the calendar in the adapter settings`;
}

/**
 * The warning for the folder of a deleted calendar that stays, because another calendar may record into the same series.
 *
 * @param gone the full id of the folder that stays
 * @param living the full id of the other calendar's folder
 * @returns the warning
 */
export function sharedRecordingText(gone: string, living: string): string {
  return `${gone} belongs to a deleted calendar but stays: its recordings may be the same as those of ${living} — delete it by hand if you no longer need it`;
}

/** The warning when the list is empty. */
export const NO_CALENDAR_TEXT = "No calendar is set up — add one in the adapter settings";

/**
 * The warning for a calendar the run skips.
 *
 * @param skipped the calendar and why
 * @returns the warning
 */
export function skippedCalendarText(skipped: SkippedCalendar): string {
  if (skipped.reason === "occupied") {
    return `Calendar ${skipped.position} cannot use the folder '${oneLine(skipped.id)}', other datapoints already live there — skipped; remove them or correct the calendar list in the adapter settings`;
  }
  if (skipped.reason === "taken") {
    return `Calendar ${skipped.position} cannot use the folder '${oneLine(skipped.id)}' yet, another calendar of the list still lives there — skipped in this run`;
  }
  if (skipped.reason === "held") {
    return `Calendar ${skipped.position} ('${oneLine(skipped.id)}') is skipped in this run, an unfinished move still holds its folder — the next start tries again`;
  }
  if (skipped.reason === "moving") {
    return `Calendar ${skipped.position} ('${oneLine(skipped.id)}') is skipped in this run, the move of its datapoints is not complete yet — the next start tries again`;
  }
  return skipped.reason === "id"
    ? `Calendar ${skipped.position} has no valid id${skipped.id ? ` ('${oneLine(skipped.id)}')` : ""} — skipped; open the adapter settings`
    : `Calendar ${skipped.position} uses the id '${oneLine(skipped.id)}' of a calendar above it — skipped; open the adapter settings`;
}

/**
 * The one info line of a run (P-04): per calendar its folder, today and the next holiday.
 *
 * @param results each calendar's folder id and published result, in list order
 * @param dateFormat the system date format
 * @returns the line
 */
export function calendarSummaryLine(
  results: ReadonlyArray<{ id: string; computed: ComputedHolidays }>,
  dateFormat: string,
): string {
  return results.map(r => forCalendar(r.id, summaryLine(r.computed, dateFormat))).join("; ");
}
