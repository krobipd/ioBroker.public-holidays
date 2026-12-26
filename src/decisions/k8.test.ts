// K8 — when two holidays fall on one date, the type rank decides, then a real holiday before a substitute day, then the id.
import { describe, expect, it } from "vitest";
import { buildDayMap } from "../lib/holiday-shared";

interface Raw {
  date: string;
  name: string;
  type: string;
  rule: string;
  substitute?: boolean;
}

const TYPES = ["public", "bank", "school", "optional", "observance"];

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
  it("K8: the higher type wins", () => {
    for (const [first, second] of [REAL_RULES, [...REAL_RULES].reverse()]) {
      const top = day("Public", "public", first);
      expect(winners(day("Observed", "observance", second), top)).toEqual([top, top]);
      const bank = day("Bank", "bank", first);
      expect(winners(bank, day("School", "school", second))).toEqual([bank, bank]);
    }
  });

  it("K8: the type decides before real or substitute", () => {
    const moved = day("Moved", "public", SUBSTITUTE_RULE, true);
    for (const rule of REAL_RULES) {
      expect(winners(moved, day("Real", "bank", rule))).toEqual([moved, moved]);
    }
  });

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
