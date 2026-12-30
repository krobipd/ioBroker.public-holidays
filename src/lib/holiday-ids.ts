// The id of a holiday — its calculation rule — and what an excluded id takes along: the substitute days of
// the holiday, and the same holiday after a data update rewrote its rule.
import type { SourceHoliday } from "./calendar-days";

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
