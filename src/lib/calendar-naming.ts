// The standard id and the standard name of a calendar: built from WHERE it applies and WHICH holidays it holds.
import { sameCode } from "./calendar-settings";

/**
 * Text made into an id: lower case, umlauts spelled out (ä → ae, ß → ss), other accents dropped,
 * every run of other characters one hyphen, no hyphen in front.
 *
 * @param text what the user typed, or a name
 * @param keepTrailingHyphen keep a hyphen at the end — while the user is still typing ("heinz-")
 * @returns the id form
 */
export function calendarSlug(text: string, keepTrailingHyphen = false): string {
  const slug = text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-/, "");
  return keepTrailingHyphen ? slug : slug.replace(/-$/, "");
}

/**
 * The area part of a standard id: the official code, unless it is digits only (every Austrian
 * state, 6 = Steiermark) — then the area's own name, which date-holidays gives without a language
 * (so the id never depends on a language setting). A name that yields nothing keeps the code.
 *
 * @param code the state or region code ("" for none)
 * @param name the area name as date-holidays has it without a language
 * @returns the part, "" without a code
 */
export function areaIdPart(code: string, name: string): string {
  if (!code) {
    return "";
  }
  return /[a-z]/i.test(code) ? code : calendarSlug(name.replace(/\\/g, "")) || code;
}

/**
 * The standard id of a calendar: `<country|system>[-<state>[-<region>]]-<type>[-<type>…]`, lower
 * case, the types in their priority order (public, bank, school, optional, observance).
 *
 * @param country the stored country code ("" when the calendar follows the system country)
 * @param statePart the state's part ({@link areaIdPart}), "" for none
 * @param regionPart the region's part, "" for none
 * @param types the enabled holiday types, in priority order
 * @returns the id, before any tie suffix
 */
export function standardCalendarId(
  country: string,
  statePart: string,
  regionPart: string,
  types: readonly string[],
): string {
  return calendarSlug([country || "system", statePart, regionPart, ...types].filter(Boolean).join("-"));
}

/**
 * An id no other calendar holds: the base itself, else the base with `-2`, `-3`, ….
 *
 * @param base the wanted id
 * @param taken the ids of the other calendars
 * @returns the first free id
 */
export function uniqueCalendarId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) {
    return base;
  }
  for (let n = 2; ; n++) {
    if (!taken.has(`${base}-${n}`)) {
      return `${base}-${n}`;
    }
  }
}

/**
 * The word for the system country in the standard calendar name, per language: the runtime and the
 * card build the same name.
 */
export const SYSTEM_COUNTRY_WORDS: Record<string, string> = {
  de: "Systemland",
  en: "System country",
  es: "País del sistema",
  fr: "Pays du système",
  it: "Paese di sistema",
  nl: "Systeemland",
  pl: "Kraj systemu",
  pt: "País do sistema",
  ru: "Страна системы",
  uk: "Країна системи",
  zh: "系统国家",
};

/**
 * The standard name of a calendar: where it applies, in the system language — "Deutschland ·
 * Nordrhein-Westfalen", "Systemland · Bayern". Nothing else goes in: not the holiday types, not the
 * bridge days, no count (krobi 2026-11-21 02:45/02:47 — a count changes with the year and every
 * exclude, and with it the folder's name in the object tree).
 *
 * @param countryName the country's display name, "" when the calendar follows the system country
 * @param areaNames the names of its state and region, as far as chosen
 * @param language the ioBroker system language ("zh-cn" reads as "zh"), English when unknown
 * @returns the name
 */
export function standardCalendarName(countryName: string, areaNames: readonly string[], language: string): string {
  const system = SYSTEM_COUNTRY_WORDS[language.toLowerCase().split("-")[0]] ?? SYSTEM_COUNTRY_WORDS.en;
  return [countryName || system, ...areaNames.filter(Boolean)].join(" · ");
}

/**
 * The display name of a country in a language. date-holidays translates country names for a handful
 * of countries only; `Intl.DisplayNames` knows every ISO region, and with `fallback: "none"` says
 * "unknown" (undefined) instead of echoing the code, so the library's own name stays the fallback.
 *
 * @param lang an ioBroker language tag
 * @returns a code → name function
 */
export function countryNamer(lang: string): (code: string, fallback: string) => string {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([lang === "zh-cn" ? "zh-Hans" : lang], { type: "region", fallback: "none" });
  } catch {
    names = null;
  }
  return (code, fallback) => {
    try {
      return names?.of(code) ?? fallback;
    } catch {
      // A code Intl does not accept as a region (none today — a guard, not a case).
      return fallback;
    }
  };
}

/**
 * The area lookups the standard id and name need — a date-holidays instance fits, and each bundle
 * passes its own (the card's is pinned to the runtime's version), so this file stays import-free.
 * date-holidays answers `undefined` for an unknown scope although its types say otherwise.
 */
export interface AreaNameSource {
  /** Country code → name, in `lang` where the data has it. */
  getCountries(lang?: string): Record<string, string> | undefined;
  /** State code → name; without `lang` the area's own name. */
  getStates(country: string, lang?: string): Record<string, string> | undefined;
  /** Region code → name; without `lang` the area's own name. */
  getRegions(country: string, state: string, lang?: string): Record<string, string> | undefined;
}

/** Where a calendar applies and which holidays it holds — what its standard id and name are built from. */
export interface CalendarScope {
  /** The stored country as a code, "" when the calendar follows the system country. */
  country: string;
  /** The system country's code, used for the areas while `country` is "". */
  systemCountry: string;
  /** The state code, "" for none. */
  state: string;
  /** The region code, "" for none. */
  region: string;
  /** The enabled holiday types, in priority order. */
  types: readonly string[];
}

/**
 * Reads a name map of date-holidays without throwing (an unknown scope may throw or answer undefined).
 *
 * @param read the lookup
 * @returns the map, or an empty one
 */
function namesOf(read: () => Record<string, string> | undefined): Record<string, string> {
  try {
    return read() ?? {};
  } catch {
    return {};
  }
}

/**
 * The name of an area in a name map, whatever case its code is stored in ({@link sameCode}): the days
 * follow either spelling, so the name does too (`Timaru` from 0.20.0 is `TIMARU` since date-holidays 3.38.1).
 *
 * @param names a code → name map
 * @param code the stored state or region code
 * @returns the name, "" when the map does not hold the code
 */
function areaName(names: Record<string, string>, code: string): string {
  const key = Object.keys(names).find(k => sameCode(k, code));
  return key === undefined ? "" : names[key];
}

/**
 * The standard id of a calendar ({@link standardCalendarId}) with its area parts looked up.
 *
 * @param scope where the calendar applies and its types
 * @param source date-holidays
 * @returns the id, before any tie suffix
 */
export function standardIdOf(scope: CalendarScope, source: AreaNameSource): string {
  const area = scope.country || scope.systemCountry;
  const states = area && scope.state ? namesOf(() => source.getStates(area)) : {};
  const regions = area && scope.state && scope.region ? namesOf(() => source.getRegions(area, scope.state)) : {};
  return standardCalendarId(
    scope.country,
    areaIdPart(scope.state, areaName(states, scope.state)),
    areaIdPart(scope.region, areaName(regions, scope.region)),
    scope.types,
  );
}

/**
 * The standard name of a calendar ({@link standardCalendarName}) with its names looked up in a language.
 *
 * @param scope where the calendar applies and its types
 * @param language the ioBroker system language
 * @param source date-holidays
 * @returns the name
 */
export function standardNameOf(scope: CalendarScope, language: string, source: AreaNameSource): string {
  const area = scope.country || scope.systemCountry;
  const countryName = scope.country
    ? countryNamer(language)(
        scope.country,
        namesOf(() => source.getCountries(language))[scope.country] ?? scope.country,
      )
    : "";
  const stateName =
    area && scope.state
      ? areaName(
          namesOf(() => source.getStates(area, language)),
          scope.state,
        )
      : "";
  const regionName =
    area && scope.state && scope.region
      ? areaName(
          namesOf(() => source.getRegions(area, scope.state, language)),
          scope.region,
        )
      : "";
  return standardCalendarName(
    countryName,
    [stateName, regionName].map(n => n.replace(/\\/g, "")),
    language,
  );
}
