// K8 — when two holidays fall on one date, the type rank decides, then a real holiday before a substitute day, then the id.
import { describe, expect, it } from "vitest";
import { buildDayMap, HOLIDAY_TYPES } from "../lib/holiday-shared";

interface Raw {
  date: string;
  name: string;
  type: string;
  rule: string;
  substitute?: boolean;
}

/** The holiday types in the order of their rank, the highest first. */
const TYPES = HOLIDAY_TYPES.map(type => type.key);
/** Every two types, the higher one first. */
const PAIRS = TYPES.flatMap((higher, i) => TYPES.slice(i + 1).map(lower => [higher, lower]));

/**
 * The holiday published for the shared date — fed in both orders, so the input order cannot decide.
 *
 * @param a one holiday
 * @param b the other holiday
 * @returns the winner for each order
 */
function winners(a: Raw, b: Raw): (Raw | undefined)[] {
  return [
    [a, b],
    [b, a],
  ].map(raws => {
    const won = buildDayMap(raws, { types: TYPES, excludes: [] }).get("2026-05-05");
    return raws.find(raw => raw.name === won?.name);
  });
}

const day = (name: string, type: string, rule: string, substitute?: boolean): Raw => ({
  date: "2026-05-05 00:00:00",
  name,
  type,
  rule,
  substitute,
});

// The ids of the two real days stand on either side of the substitute's: whichever way the id decides, it would give
// one of the two cases to the substitute.
const SUBSTITUTE_RULE = "substitutes 05-02 if saturday then next tuesday";
const REAL_RULES = ["05-05", "tuesday after 05-01"];

describe("K8 two holidays on one date", () => {
  it.each(PAIRS)("K8: the type rank decides, whatever the ids: %s before %s", (higher, lower) => {
    for (const [first, second] of [REAL_RULES, [...REAL_RULES].reverse()]) {
      const top = day("Higher", higher, first);
      expect(winners(day("Lower", lower, second), top)).toEqual([top, top]);
    }
  });

  it.each(PAIRS)(
    "K8: it decides before real or substitute, whichever is the substitute: %s before %s",
    (higher, lower) => {
      for (const rule of REAL_RULES) {
        const moved = day("Higher", higher, SUBSTITUTE_RULE, true);
        expect(winners(day("Lower", lower, rule), moved)).toEqual([moved, moved]);
        const real = day("Higher", higher, rule);
        expect(winners(day("Lower", lower, SUBSTITUTE_RULE, true), real)).toEqual([real, real]);
      }
    },
  );

  it("K8: on the same type, the real holiday wins over a substitute day, whatever their ids", () => {
    for (const rule of REAL_RULES) {
      const real = day("Real", "public", rule);
      expect(winners(day("Moved", "public", SUBSTITUTE_RULE, true), real)).toEqual([real, real]);
    }
  });

  it("K8: otherwise the id decides — neither the order nor the name does", () => {
    const [one, two] = REAL_RULES;
    const rules = [
      ...winners(day("Alpha", "public", one), day("Beta", "public", two)),
      ...winners(day("Beta", "public", one), day("Alpha", "public", two)),
    ].map(won => won?.rule);
    expect(new Set(rules).size).toBe(1);
  });
});
