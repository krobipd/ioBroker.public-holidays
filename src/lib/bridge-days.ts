// The weekend of each country and the bridge days.
import { shiftKey } from "./calendar-days";

/**
 * The weekday of a calendar key, 0 = Sunday … 6 = Saturday.
 *
 * @param dateKey the calendar key
 * @returns the weekday number
 */
function weekday(dateKey: string): number {
  return new Date(`${dateKey}T00:00:00`).getDay();
}

/**
 * Countries whose weekend is not Saturday + Sunday (0 = Sunday … 6 = Saturday). Source: the
 * weekend data date-holidays itself carries (BD — the only entry that differs from Saturday +
 * Sunday), otherwise Unicode CLDR weekData as Node's `Intl.Locale#getWeekInfo` reports it (the
 * guard holiday-days.test.ts holds this table against both for every country date-holidays knows).
 */
const WEEKEND_EXCEPTIONS: Record<string, readonly number[]> = {
  BD: [5, 6],
  BH: [5, 6],
  DZ: [5, 6],
  EG: [5, 6],
  IL: [5, 6],
  LY: [5, 6],
  SA: [5, 6],
  SD: [5, 6],
  IR: [5],
  IN: [0],
  UG: [0],
};

/**
 * The weekend days of a country.
 *
 * @param country the alpha-2 country code
 * @returns the weekday numbers (0 = Sunday … 6 = Saturday)
 */
export function weekendDays(country: string): readonly number[] {
  return WEEKEND_EXCEPTIONS[country.toUpperCase()] ?? [6, 0];
}

/** The holiday types that are a day off — only these make a neighbouring working day a bridge day. */
export const BRIDGE_TRIGGER_TYPES = ["public", "bank"];

/**
 * The bridge days in `year`: a working day squeezed between two days off, at least one of them a
 * holiday — so a single day off bridges the gap to the weekend or to the next holiday. With a
 * Saturday + Sunday weekend that is a Friday after a Thursday holiday, a Monday before a Tuesday
 * holiday, and a weekday framed by two holidays (Wednesday between Tuesday and Thursday, Tuesday
 * between Monday and Wednesday …). The weekend is the country's own: a Friday + Saturday weekend
 * makes Thursday the bridge after a Wednesday holiday, and never a Friday.
 *
 * A bridge day never lands on a weekend day or on a holiday, and a bridge day never makes another
 * one (`holidayKeys` holds the holidays only).
 *
 * @param holidayKeys every holiday date-key currently known (may span several years)
 * @param triggerKeys the holiday date-keys that may start a bridge (whole-day days off)
 * @param year only triggers in this year start a bridge day
 * @param weekend the country's weekend days
 * @returns the bridge-day calendar keys
 */
export function detectBridgeKeys(
  holidayKeys: Set<string>,
  triggerKeys: Iterable<string>,
  year: number,
  weekend: readonly number[],
): string[] {
  const isOff = (key: string): boolean => weekend.includes(weekday(key)) || holidayKeys.has(key);
  const bridges = new Set<string>();
  const prefix = String(year);
  for (const trigger of triggerKeys) {
    if (!trigger.startsWith(prefix)) {
      continue;
    }
    for (const candidate of [shiftKey(trigger, -1), shiftKey(trigger, 1)]) {
      if (!isOff(candidate) && isOff(shiftKey(candidate, -1)) && isOff(shiftKey(candidate, 1))) {
        bridges.add(candidate);
      }
    }
  }
  return [...bridges];
}
