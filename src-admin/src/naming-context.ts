import Holidays from "date-holidays";
// The same resolution of the stored system country the runtime applies (both admin lists).
import { resolveCountryName } from "../../src/lib/country-codes.js";
import type { NamingContext } from "./calendar-list";

/** The card's date-holidays — the area names of the standard name and id. */
const HOLIDAYS = new Holidays();

/** The codes the card's date-holidays has data for — the set country resolution checks against. */
export const SUPPORTED_COUNTRIES = new Set(Object.keys(HOLIDAYS.getCountries()));

/**
 * What the standard name and id are built from — the same system country, language and data the
 * runtime takes.
 *
 * @param systemCountry `system.config.common.country` — a country NAME from one of the two admin lists
 * @param systemLanguage `system.config.common.language`
 * @returns the naming context
 */
export function namingContext(systemCountry: string, systemLanguage: string): NamingContext {
  return {
    systemCountry: systemCountry ? resolveCountryName(systemCountry, SUPPORTED_COUNTRIES).code : "",
    language: systemLanguage,
    source: HOLIDAYS,
    supported: SUPPORTED_COUNTRIES,
  };
}
