// The SINGLE source for everything the runtime (src/) and the admin card (src-admin/) must agree
// on: how the stored settings are read, the holiday type list, the scope-code rules, the exclude id,
// the same-date collision rule, the bridge-day algorithm including its name, the day list over its
// three-year window (buildScopeDays) and the calendar keys.
//
// Until v0.15.1 each of these lived twice — once here, once in src-admin — because "importing from
// src/ would risk the MF build". That was an assertion, never a measurement. Measured 2026-09-06:
// `src-admin` type-checks (`tsc`, noEmit) and bundles (`npm run build:admin`, Vite 8 +
// @module-federation/vite 1.19.1) a relative import from `src/lib/` without complaint. So the
// copies are gone and with them the four parity guards that policed them; what remains is the
// single-source guard (single-source.test.ts), which fails if a second definition reappears.
//
// This file must stay IMPORT-FREE. It is pulled into two independent bundles, and a dependency
// here (date-holidays, ioBroker types, React) would drag that dependency into both.

/** One holiday type: the date-holidays key, its `native` checkbox and the admin default. */
export interface HolidayType {
  /** The date-holidays type. */
  key: string;
  /** The `native` checkbox that enables it. */
  flag: string;
  /** Whether the admin enables it out of the box. */
  defaultOn: boolean;
}

/**
 * The five holiday types date-holidays emits, in priority order (index 0 wins a same-date
 * collision). `defaultOn` mirrors the admin default — only public is enabled out of the box.
 */
export const HOLIDAY_TYPES: HolidayType[] = [
  { key: "public", flag: "typePublic", defaultOn: true },
  { key: "bank", flag: "typeBank", defaultOn: false },
  { key: "school", flag: "typeSchool", defaultOn: false },
  { key: "optional", flag: "typeOptional", defaultOn: false },
  { key: "observance", flag: "typeObservance", defaultOn: false },
];

const TYPE_PRIORITY = HOLIDAY_TYPES.map(t => t.key);

/**
 * Rank of a holiday type for the same-date collision; unknown types rank last.
 *
 * @param type the date-holidays type
 * @returns the index in {@link HOLIDAY_TYPES}, or one past the end for an unknown type
 */
export function typeRank(type: string): number {
  const i = TYPE_PRIORITY.indexOf(type);
  return i === -1 ? TYPE_PRIORITY.length : i;
}

/**
 * The enabled holiday types for a set of raw `native` flags. A `defaultOn` type counts as enabled
 * unless it is explicitly `false`; every other type only when it is explicitly `true` — the admin
 * card and the runtime must read an unset checkbox the same way.
 *
 * @param getFlag reads one raw native field
 * @returns the enabled type keys, in priority order
 */
export function enabledTypeKeys(getFlag: (flag: string) => unknown): string[] {
  return HOLIDAY_TYPES.filter(t => (t.defaultOn ? getFlag(t.flag) !== false : getFlag(t.flag) === true)).map(
    t => t.key,
  );
}

/**
 * One trimmed string field of a raw `native` record; "" when unset or not a string. The runtime and
 * the card read the stored scope the same way — a hand-edited `" BY"` is Bavaria on both sides.
 *
 * @param record the raw `native` record
 * @param attr the field name
 * @returns the trimmed value, or ""
 */
export function readTrimmed(record: Record<string, unknown>, attr: string): string {
  const v = record[attr];
  return typeof v === "string" ? v.trim() : "";
}

/**
 * The string entries of a raw `native` list field; [] for anything else.
 *
 * @param record the raw `native` record
 * @param attr the field name
 * @returns the strings it contains
 */
export function readStringArray(record: Record<string, unknown>, attr: string): string[] {
  const v = record[attr];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

// --- scope codes ---------------------------------------------------------------------------------

/**
 * Whether two state/region codes name the same scope. date-holidays upper-cases what it is given,
 * so a hand-written `by` IS Bavaria — runtime and card must not call it unknown.
 *
 * @param a one code
 * @param b the other
 * @returns true when they are the same code regardless of case
 */
export function sameCode(a: string, b: string): boolean {
  return a.toUpperCase() === b.toUpperCase();
}

/**
 * Whether date-holidays can load a state/region key at all. It upper-cases every key it is handed
 * (`splitName`), so a key written in mixed case silently loads the broader scope instead (library
 * defect, date-holidays issue 671: `NZ/CAN/Timaru` and ten Cook Islands up to 3.38.0, none since 3.38.1).
 *
 * @param key the state or region key as the data spells it
 * @returns false for a mixed-case key
 */
export function isLoadableScopeKey(key: string): boolean {
  return key === key.toUpperCase();
}

/** What a calendar's settings say about where it applies and which holidays it holds. */
export interface StoredScope {
  /** The stored country as a code, the stored value verbatim when it does not resolve, "" for none. */
  country: string;
  /** The state code, "" for none. */
  state: string;
  /** The region code, "" for none. */
  region: string;
  /** The enabled holiday types, in priority order. */
  types: string[];
}

/**
 * The scope a calendar's settings hold. A country NAME that found its way into them ("Austria") resolves on
 * both sides alike; one that does not is kept, so the log and the card can name it.
 *
 * @param settings the raw settings of a calendar
 * @param codeOf the country code of a stored value, "" when it does not resolve — each side asks its own date-holidays
 * @returns the scope
 */
export function readScope(settings: Record<string, unknown>, codeOf: (stored: string) => string): StoredScope {
  const stored = readTrimmed(settings, "country");
  return {
    country: stored ? codeOf(stored) || stored : "",
    state: readTrimmed(settings, "state"),
    region: readTrimmed(settings, "region"),
    types: enabledTypeKeys(flag => settings[flag]),
  };
}

/**
 * The stable id of a holiday: its calculation rule, cleaned. Ids are written by the admin card and
 * matched verbatim against the ids the runtime computes, so both sides MUST derive them here.
 * Measured against date-holidays 3.36.1 over all 206 countries and 2025-2027: 0 of 10 180 holidays
 * fall back to the name branch — every id comes from the rule and is therefore language-independent.
 *
 * @param name the localized holiday name (fallback only)
 * @param rule the date-holidays calculation rule
 * @returns the id used for excludes and for breaking a collision tie
 */
export function toHolidayId(name: string, rule?: string): string {
  if (rule) {
    const clean = rule
      .replace(/\s+/g, "_")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .toLowerCase();
    if (clean.length > 3) {
      return clean;
    }
  }
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .replace(/\s+/g, "_")
    .toLowerCase();
}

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
 * The weekday of a calendar key, 0 = Sunday … 6 = Saturday.
 *
 * @param dateKey the calendar key
 * @returns the weekday number
 */
function weekday(dateKey: string): number {
  return new Date(`${dateKey}T00:00:00`).getDay();
}

// --- holidays that last several days -------------------------------------------------------------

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

// --- weekend and bridge days ---------------------------------------------------------------------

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

// --- excluding a holiday together with its substitutes -------------------------------------------

const CONDITION = /_(?:if|not_on|and)_/;

/** The prefix date-holidays gives the id of a day moved by a `substitutes` rule. */
const SUBSTITUTE_PREFIX = "substitutes_";

/**
 * Whether an id is the id of a substitute day (`substitutes_12-26_if_saturday_then_next_monday`).
 *
 * @param id a holiday id
 * @returns true for a substitute id
 */
export function isSubstituteId(id: string): boolean {
  return id.startsWith(SUBSTITUTE_PREFIX);
}

/**
 * The date part of a holiday id — the id without the `substitutes_` prefix, cut before its first
 * condition: `substitutes_12-26_if_saturday_then_next_monday` and `12-26` both give `12-26`.
 * Measured over all 628 scopes and 2020-2035 (date-holidays 3.37.0): every substitute id carries
 * an `_if_` (some as `_and_if_`), a few base ids a `_not_on_`.
 *
 * @param id a holiday id
 * @returns its date part
 */
export function excludeKey(id: string): string {
  const s = isSubstituteId(id) ? id.slice(SUBSTITUTE_PREFIX.length) : id;
  const m = CONDITION.exec(s);
  return m ? s.slice(0, m.index) : s;
}

/**
 * Whether an entry is a moved day: flagged by date-holidays, or computed by a `substitutes` rule
 * (HK "The first weekday after Christmas Day" carries the rule but not the flag).
 *
 * @param h the holiday
 * @param id its id
 */
function isSubstituteEntry(h: Pick<SourceHoliday, "substitute">, id: string): boolean {
  return h.substitute === true || isSubstituteId(id);
}

/**
 * Which holiday each substitute day stands in for, as id → id. A substitute (GB "Boxing Day
 * (substitute day)" on 2026-12-28) has an id of its own, so excluding Boxing Day used to leave its
 * substitute standing. A substitute is attributed to the one non-substitute holiday of the same
 * scope with the same {@link excludeKey}; where several share it (US-TX: Emancipation Day and
 * Juneteenth, both 06-19), to the one whose name starts the substitute's name; otherwise to none —
 * a wrong attribution would silently drop another holiday's day.
 *
 * @param raws every holiday of the scope in the evaluated window, all types
 * @returns substitute id → the id of the holiday it replaces
 */
export function substituteBases(raws: readonly SourceHoliday[]): Map<string, string> {
  const bases = new Map<string, Map<string, string>>();
  for (const h of raws) {
    const id = toHolidayId(h.name, h.rule);
    if (!isSubstituteEntry(h, id)) {
      const key = excludeKey(id);
      const named = bases.get(key) ?? new Map<string, string>();
      named.set(id, h.name);
      bases.set(key, named);
    }
  }
  const result = new Map<string, string>();
  for (const h of raws) {
    const id = toHolidayId(h.name, h.rule);
    if (!isSubstituteEntry(h, id) || result.has(id)) {
      continue;
    }
    const candidates = bases.get(excludeKey(id));
    if (!candidates) {
      continue;
    }
    const ids = [...candidates.keys()];
    const chosen = ids.length === 1 ? ids : ids.filter(base => h.name.startsWith(candidates.get(base) ?? "\u0000"));
    if (chosen.length === 1 && chosen[0] !== id) {
      result.set(id, chosen[0]);
    }
  }
  return result;
}

// --- an excluded holiday whose rule a data update rewrote ----------------------------------------
//
// An exclude is stored as the id of the holiday's rule. A date-holidays update that rewrites the rule
// ("12-24" → "12-24 since 2026", "05-01" → "05-01 if tuesday then previous monday …") gives the same
// holiday a new id, and the exclude would let the day come back. It keeps acting when the holiday is
// unambiguously the same (krobi 2026-12-23 11:29). Measured over all scopes from 3.30.2, 3.33.0, 3.36.1
// and 3.37.0 to 3.40.1: no exclude moved to another holiday.

/** Where the condition or duration of a rule id begins — what an update adds, drops or changes. */
const RULE_CONDITION = /_(?:(?:if|not_on|and|since|prior_to)_|in_(?:even|odd|leap|non-leap)_|every_\d|pt?\d)/;

/** "X if … then …" without "and" is the moved day alone — never the same holiday as X itself. */
const MOVED_DAY = /(?<!_and)_if_/;

/**
 * The date part of a rule id, without any condition or duration.
 *
 * @param id a holiday id
 * @returns the id up to its first condition
 */
function ruleDate(id: string): string {
  const m = RULE_CONDITION.exec(id);
  return m ? id.slice(0, m.index) : id;
}

/**
 * The holidays that stand on the same date part as an id, whatever condition their rule carries.
 *
 * @param id a holiday id
 * @param ids the ids to look through
 * @returns the matching ids, substitutes left out
 */
export function sameDateIds(id: string, ids: Iterable<string>): string[] {
  return [...ids].filter(other => !isSubstituteId(other) && ruleDate(other) === ruleDate(id));
}

/** The states and regions date-holidays has data for. */
export interface AreaSource {
  /** State code → name. */
  getStates(country: string): Record<string, string> | undefined;
  /** Region code → name. */
  getRegions(country: string, state: string): Record<string, string> | undefined;
}

/**
 * Every area below a country: each state and, right after it, each of its regions.
 *
 * @param source a date-holidays instance
 * @param country the country code
 * @returns the areas; the region is "" for a state as a whole
 */
export function countryAreas(source: AreaSource, country: string): { state: string; region: string }[] {
  return Object.keys(source.getStates(country) ?? {}).flatMap(state => [
    { state, region: "" },
    ...Object.keys(source.getRegions(country, state) ?? {}).map(region => ({ state, region })),
  ]);
}

/** What {@link otherAreaRuleIds} reads of a date-holidays instance. */
export interface RuleSource extends AreaSource {
  /** The rules of the instance's scope. */
  getRules(): object[];
}

/**
 * The ids of the rules that hold in another state or region of the country but not in the scope itself. An
 * exclude found here is a leftover of another area (kept after the location was narrowed), no rewritten rule.
 * A rule the scope itself still carries but no longer yields does not count: a newer rule covers it
 * (HU "12-24" beside "12-24 since 2026").
 *
 * @param own the scope's date-holidays instance
 * @param country the country code
 * @param make builds the date-holidays instance of a scope
 * @returns the ids
 */
export function otherAreaRuleIds(
  own: RuleSource,
  country: string,
  make: (country: string, state: string, region: string) => RuleSource,
): Set<string> {
  const idsOf = (source: RuleSource): string[] =>
    (source.getRules() as { rule?: string }[]).map(r => toHolidayId("", r.rule));
  const base = make(country, "", "");
  const ids = new Set(idsOf(base));
  for (const { state, region } of countryAreas(base, country)) {
    idsOf(make(country, state, region)).forEach(id => ids.add(id));
  }
  idsOf(own).forEach(id => ids.delete(id));
  return ids;
}

/**
 * The stored excludes under the ids the data carries today: an id the scope no longer yields becomes the
 * id of the one holiday of the scope with the same date part. No such holiday, more than one, or a rule
 * of another area: the id stays as stored — a guess would silently drop another holiday. A stored
 * substitute id is never widened to its holiday.
 *
 * @param excludes the stored ids
 * @param raws every holiday of the scope in the evaluated window, all types
 * @param otherAreaRules the rule ids of the country's other areas ({@link otherAreaRuleIds}) — asked only
 *   when a stored id is missing from the scope and a candidate exists, because it builds every scope of the country
 * @returns the ids to exclude, in stored order, none twice
 */
export function currentExcludes(
  excludes: readonly string[],
  raws: readonly SourceHoliday[],
  otherAreaRules: () => ReadonlySet<string>,
): string[] {
  const all = new Set(raws.map(h => toHolidayId(h.name, h.rule)));
  let foreign: ReadonlySet<string> | undefined;
  const current = excludes.map(id => {
    if (all.has(id) || isSubstituteId(id)) {
      return id;
    }
    const same = sameDateIds(id, all);
    if (same.length !== 1 || (MOVED_DAY.test(id) && same[0] === ruleDate(id))) {
      return id;
    }
    foreign ??= otherAreaRules();
    return foreign.has(id) ? id : same[0];
  });
  return [...new Set(current)];
}

// --- the day list the runtime publishes and the card previews ------------------------------------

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

// --- dates for people ----------------------------------------------------------------------------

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

// --- Several calendars in one instance (concept accepted by krobi 2026-11-20 22:43, built from 22:59) ---
//
// Every calendar carries the settings the whole instance carried up to 0.20.x (same field names, so
// the card's tiers and the runtime's config reader work on one calendar record unchanged), plus its
// name and its id — the folder it publishes under. The id rule follows the fleet's device-id scheme:
// WHERE the calendar applies and WHICH holidays it holds, never the display name.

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

// --- the folders follow their calendars: one rule for the run and the card's red box ---------------
//
// The uid in a folder's `native` binds it to its calendar (design decision 20): a calendar that gets
// a new id takes its folder along, a deleted calendar takes it away. A folder whose calendar is gone
// stays only when a calendar without a folder of its own now holds its id — the same datapoints live
// on under the same ids. Not when they came from another id: they go on recording under that one, which
// the new calendar knows nothing of, so the next calendar there would write into the same series.

/** A calendar folder in the object tree. */
export interface TreeFolder {
  /** The folder id below the instance. */
  id: string;
  /** The calendar uid in its `native` ("" for none). */
  uid: string;
  /** The ids its calendar had before, as its `native` notes them. */
  former: readonly string[];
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

/** A folder that moves to the new id of its calendar. */
export interface FolderMove {
  /** The calendar's uid. */
  uid: string;
  /** The folder id so far. */
  from: string;
  /** The folder id after the move. */
  to: string;
}

/** What the calendar list does to the calendar folders. */
export interface FolderPlan {
  /** The folders that move, in folder order. */
  moves: FolderMove[];
  /** The ids of the folders that go. */
  removals: string[];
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

/**
 * Whether a calendar without a folder of its own may go on with the one a deleted calendar left at its id:
 * not when that one came from an id the calendar never had — its recordings go on under that id.
 *
 * @param folder the folder at the calendar's id
 * @param former the ids the calendar had before
 * @returns true when the datapoints live on for the calendar
 */
export function mayTakeOver(folder: TreeFolder, former: readonly string[]): boolean {
  return folder.former.every(id => id === folder.id || former.includes(id));
}

/**
 * What the calendar list does to the calendar folders: a folder whose calendar holds a new id moves
 * there; a folder whose calendar is gone goes, unless a calendar without a folder of its own holds
 * its id and may take it over ({@link mayTakeOver}). A calendar whose id cannot be published leaves its
 * folder untouched. Whether a target is free is not decided here: the fleet's move master never writes over another object (datapoint-move.ts). Of
 * two folders with one uid, the one at the calendar's id (else the first) is the calendar's; the other
 * counts as one without a calendar.
 *
 * @param folders the calendar folders in the tree
 * @param calendars the calendars of the list ({@link treeCalendars})
 * @returns the moves and the folders that go
 */
export function planFolders(folders: readonly TreeFolder[], calendars: readonly TreeCalendar[]): FolderPlan {
  const byUid = new Map<string, TreeCalendar>();
  const byId = new Map<string, TreeCalendar>();
  for (const c of calendars) {
    if (c.uid) {
      byUid.set(c.uid, c);
    }
    if (c.usable) {
      byId.set(c.id, c);
    }
  }
  const owned = new Map<string, TreeFolder>();
  for (const f of folders) {
    if (f.uid && byUid.get(f.uid)?.id === f.id) {
      owned.set(f.uid, f);
    }
  }
  for (const f of folders) {
    if (f.uid && byUid.has(f.uid) && !owned.has(f.uid)) {
      owned.set(f.uid, f);
    }
  }
  const ownerOf = new Map<string, TreeCalendar>();
  for (const [uid, f] of owned) {
    ownerOf.set(f.id, byUid.get(uid) as TreeCalendar);
  }
  const moves: FolderMove[] = [];
  const removals: string[] = [];
  for (const f of folders) {
    const calendar = ownerOf.get(f.id);
    if (calendar) {
      if (calendar.usable && calendar.id !== f.id) {
        moves.push({ uid: f.uid, from: f.id, to: calendar.id });
      }
      continue;
    }
    const holder = byId.get(f.id);
    if (!holder || owned.has(holder.uid) || !mayTakeOver(f, holder.former)) {
      removals.push(f.id);
    }
  }
  return { moves, removals };
}

/**
 * The folder that stays although a folder that would go has lived at one id with it, now or before: their
 * datapoints can record into one series, and deleting the recorded values of one would delete the other's.
 *
 * @param id the folder that would go
 * @param folders the calendar folders in the tree
 * @param removals every folder that would go
 * @returns the folder that stays, undefined when none shares an id
 */
export function sharesRecording(
  id: string,
  folders: readonly TreeFolder[],
  removals: readonly string[],
): TreeFolder | undefined {
  const gone = [id, ...(folders.find(f => f.id === id)?.former ?? [])];
  return folders.find(f => !removals.includes(f.id) && [f.id, ...f.former].some(held => gone.includes(held)));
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
