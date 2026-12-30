// How the stored settings of a calendar are read: the holiday types and their checkboxes, the plain
// fields, and the codes of a scope. The adapter and the settings card read them HERE, so a hand-edited
// value means the same on both sides.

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
