// The names holidays and bridge days are published under: the language rule and the adapter's own bridge-day text.

/** The bridge-day name per language — the SAME text the card's preview labels a bridge day with. */
export const BRIDGE_DAY_NAMES: Record<string, string> = {
  de: "Brückentag",
  en: "Bridge day",
  es: "Día puente",
  fr: "Jour de pont",
  it: "Ponte",
  nl: "Brugdag",
  pl: "Dzień pomostowy",
  pt: "Dia de ponte",
  ru: "День-мост",
  uk: "День-міст",
  zh: "桥接日",
};

/**
 * The bridge-day name for a language tag ("zh-cn" → "zh"), English when the language is unknown.
 *
 * @param language an ioBroker language tag
 * @returns the localized bridge-day name
 */
export function bridgeDayName(language: string): string {
  const lang = language.toLowerCase().split("-")[0];
  return BRIDGE_DAY_NAMES[lang] ?? BRIDGE_DAY_NAMES.en;
}

/** The languages the adapter can present holiday names in (ioBroker languages, "zh-cn" as "zh"). */
export const SUPPORTED_LANGS = ["de", "en", "es", "fr", "it", "nl", "pl", "pt", "ru", "uk", "zh"];

/**
 * The languages to ask date-holidays for: the system language when the country's data carries it, in
 * front of it the country's own form of it (`de-at` "Christtag", `de-ch` "Stephanstag", `en-us` "Labor
 * Day"; krobi 2026-12-23), with English behind it as the fallback; English alone otherwise. The runtime AND
 * the card's preview and exclude list use this, so the names the card shows are the names the adapter publishes —
 * until 0.17.0 the card asked for the admin language alone, date-holidays then fell back to the
 * country's own language, and 10 of 11 languages showed names that never reached a state.
 *
 * @param systemLang the ioBroker system language ("de", "zh-cn", ...)
 * @param available the languages the country's data carries (`Holidays#getLanguages()`)
 * @returns the languages to set, most preferred first
 */
export function pickHolidayLanguages(systemLang: string, available: readonly string[]): string[] {
  const lang = systemLang.toLowerCase().split("-")[0];
  if (!SUPPORTED_LANGS.includes(lang) || !available.includes(lang)) {
    return ["en"];
  }
  const own = available.filter(a => a.startsWith(`${lang}-`));
  return lang === "en" ? [...own, "en"] : [...own, lang, "en"];
}
