// P-01 — every release ships the newest version of the calendar library that runs with the ioBroker standard valid at the
// time, fixed inside the adapter package; the settings page computes with exactly the same version; new holiday data
// comes with an adapter update only.
// The card half: the card bundles the version the adapter ships. (The rest: src/decisions/p01.test.ts.)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The date-holidays version a lock file holds — what `npm ci` installs, and so what is packed or bundled.
 *
 * @param folder the folder of the lock file, from the card folder
 * @returns the version
 */
function lockedVersion(folder: string): string {
  const lock = JSON.parse(readFileSync(join(process.cwd(), folder, "package-lock.json"), "utf8")) as {
    packages: Record<string, { version: string }>;
  };
  return lock.packages["node_modules/date-holidays"].version;
}

describe("P-01 the card ships the adapter's date-holidays", () => {
  it("P-01: the card computes with the version the adapter ships", () => {
    expect(lockedVersion(".")).toBe(lockedVersion(".."));
  });
});
