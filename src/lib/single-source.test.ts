import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";

// Until v0.15.1 the runtime and the admin card each carried their own copy of the holiday id, the
// type list, the collision rule and the bridge-day algorithm — plus, unguarded, their own
// translation table for the bridge-day NAME. Four parity tests policed four of the five copies;
// the fifth had nothing.
//
// The stated reason ("importing from src/ would risk the MF build") was an assertion. Measured
// 2026-09-06: `src-admin` type-checks and bundles a relative import from `src/lib/` without
// complaint, so all five copies collapsed into holiday-shared.ts and the parity tests went with
// them. This guard replaces all four: it fails when a SECOND definition of any of these
// reappears anywhere in the source tree — which is how the drift would start again.

const adapterDir = join(__dirname, "..", "..");
const ROOTS = [join(adapterDir, "src"), join(adapterDir, "src-admin", "src")];
const LIB = join(adapterDir, "src", "lib");
const SHARED = join(LIB, "holiday-shared.ts");
/** The topic files behind the entrance, as it names them. */
const TOPICS = [...readFileSync(SHARED, "utf8").matchAll(/^export \* from "\.\/([\w-]+)";$/gm)].map(m => m[1]);

/**
 * Every .ts/.tsx source file. Tests are excluded (a test may legitimately spell a rule out), and so
 * are `.d.ts` files: a generated declaration is a mirror of its source, not a second definition.
 *
 * @param dir the directory to walk
 */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      out.push(...sourceFiles(p));
    } else if (
      /\.tsx?$/.test(entry) &&
      !entry.endsWith(".d.ts") &&
      !entry.endsWith(".test.ts") &&
      !entry.endsWith(".test.tsx")
    ) {
      out.push(p);
    }
  }
  return out;
}

/**
 * A path with forward slashes, whatever the platform uses. The first version of this file compared
 * against literal "/src/lib/" and passed on macOS/Linux while failing on the Windows CI leg.
 *
 * @param p an absolute path
 * @returns the same path with "/" separators
 */
function posix(p: string): string {
  return p.split(sep).join("/");
}

const COUNTRY_CODES = join(LIB, "country-codes.ts");

/**
 * Markers that must occur in ONE file of src/lib/ and nowhere else. Matched on
 * the BODY, not the name: a copy pasted back under another name would otherwise walk straight past
 * the guard (measured twice — the first toHolidayId marker, and in the 0.17.0 audit an arrow-function
 * copy of `beats`, `typeRank` and the Thursday rule that the name markers let through).
 */
const SINGLE_SOURCE: Array<{ what: string; marker: RegExp; home: string }> = [
  { what: "the exclude id (toHolidayId)", marker: /\[\^a-zA-Z0-9\\s\]/, home: "holiday-ids" },
  { what: "the calendar id (calendarSlug)", marker: /\[\^a-z0-9-\]\+/, home: "calendar-naming" },
  { what: "the exclude id's rule cleaning", marker: /\[\^a-zA-Z0-9_-\]/, home: "holiday-ids" },
  { what: "the holiday type list", marker: /flag:\s*"typePublic"/, home: "calendar-settings" },
  { what: "the collision rule's type step (beats)", marker: /rank\s*!==\s*0/, home: "day-list" },
  {
    what: "the collision rule's substitute step (beats)",
    marker: /IsSubstitute\s*!==\s*\w+IsSubstitute/,
    home: "day-list",
  },
  { what: "the type ranking (typeRank)", marker: /\.indexOf\(type\)/, home: "calendar-settings" },
  { what: "the bridge-day rule", marker: /isOff\(shiftKey\(\w+,\s*-1\)\)/, home: "bridge-days" },
  { what: "the bridge-day trigger types", marker: /\["public",\s*"bank"\]/, home: "bridge-days" },
  { what: "the weekend table", marker: /BD:\s*\[5,\s*6\]/, home: "bridge-days" },
  { what: "the multi-day expansion (noon rule)", marker: /\+\s*NOON_MS\s*</, home: "calendar-days" },
  { what: "the exclude key of a substitute", marker: /_\(\?:if\|not_on\|and\)_/, home: "holiday-ids" },
  { what: "the substitute attribution", marker: /h\.name\.startsWith\(/, home: "holiday-ids" },
  { what: "the holiday occurrence of a day", marker: /`\$\{id\}@\$\{keys\[0\]\}`/, home: "day-list" },
  { what: "the holiday-name language rule", marker: /available\.includes\(lang\)/, home: "holiday-names" },
  { what: "the bridge-day names", marker: /BRIDGE_DAY_NAMES\s*[:=]\s*(Record|\{)/, home: "holiday-names" },
  {
    what: "the three-year window of the day list",
    marker: /\[\s*\w+\s*-\s*1,\s*\w+,\s*\w+\s*\+\s*1\s*\]/,
    home: "day-list",
  },
  { what: "the days published today", marker: /\.date\s*>\s*todayKey/, home: "day-list" },
  {
    what: "the stored-field reader (trimmed)",
    marker: /typeof v === "string" \? v\.trim\(\)/,
    home: "calendar-settings",
  },
  { what: "the stored-list reader", marker: /\(x\): x is string => typeof x === "string"/, home: "calendar-settings" },
  {
    what: "the scope-code match regardless of case",
    marker: /\.toUpperCase\(\)\s*===\s*\w+\.toUpperCase\(\)/,
    home: "calendar-settings",
  },
  { what: "the loadable scope-key rule", marker: /(\w+)\s*===\s*\1\.toUpperCase\(\)/, home: "calendar-settings" },
  { what: "the substitute-id prefix", marker: /"substitutes_"/, home: "holiday-ids" },
  { what: "one day in milliseconds", marker: /86400000/, home: "calendar-days" },
  { what: "the calendar-key format", marker: /padStart\(2,\s*"0"\)/, home: "calendar-days" },
  { what: "the stored country as a code", marker: /\|\|\s*stored\s*:\s*""/, home: "calendar-settings" },
  { what: "the walk over a country's areas", marker: /Object\.keys\(\w+\.getRegions\(/, home: "holiday-ids" },
  { what: "the admin wizard's country names", marker: /"Ivory Coast":\s*"CI"/, home: "country-codes" },
  {
    what: "the country resolution",
    marker: /reason:\s*"ambiguous"|"ambiguous"\s*:\s*"no-data"/,
    home: "country-codes",
  },
];

describe("one definition, not two (src/ and src-admin/ share holiday-shared.ts)", () => {
  const files = ROOTS.flatMap(sourceFiles);

  it("finds source files on both sides", () => {
    expect(files.some(f => posix(f).includes("/src/lib/"))).toBe(true);
    expect(files.some(f => posix(f).includes("/src-admin/src/"))).toBe(true);
  });

  for (const { what, marker, home } of SINGLE_SOURCE) {
    it(`${what} is defined only in ${home}.ts`, () => {
      const defining = files.filter(f => marker.test(readFileSync(f, "utf8"))).map(posix);
      expect(defining).toEqual([posix(join(LIB, `${home}.ts`))]);
    });
  }

  it("country-codes.ts stays import-free (the admin card bundles it too)", () => {
    expect(readFileSync(COUNTRY_CODES, "utf8")).not.toMatch(/^\s*import\s/m);
  });

  it("the topic files behind holiday-shared.ts import only each other (they land in two independent builds)", () => {
    expect(TOPICS.length).toBeGreaterThan(0);
    for (const topic of TOPICS) {
      const imported = [...readFileSync(join(LIB, `${topic}.ts`), "utf8").matchAll(/\bfrom "([^"]+)"/g)].map(m => m[1]);
      expect(
        imported.filter(from => !TOPICS.includes(from.replace("./", ""))),
        topic,
      ).toEqual([]);
    }
  });

  it("nobody imports a topic file past the entrance", () => {
    const inside = new Set([SHARED, ...TOPICS.map(topic => join(LIB, `${topic}.ts`))].map(posix));
    const past = new RegExp(`(?:from |import\\()"[^"]*/(?:${TOPICS.join("|")})(?:\\.js)?"`);
    // src-admin has files of its own beside these; only a path into src/lib/ counts there
    const reaches = (f: string): boolean =>
      readFileSync(f, "utf8")
        .split("\n")
        .some(line => past.test(line) && (posix(f).includes("/src/lib/") || line.includes("/lib/")));
    expect(files.map(posix).filter(f => !inside.has(f) && reaches(f))).toEqual([]);
  });

  it("the admin card imports the shared module rather than copying from it", () => {
    for (const rel of ["exclude-options.ts", "scope-options.ts", "HolidayPanel.tsx", "Tiers.tsx"]) {
      const text = readFileSync(join(adapterDir, "src-admin", "src", rel), "utf8");
      expect(text, `${rel} does not import holiday-shared`).toContain("../../src/lib/holiday-shared.js");
    }
  });
});
