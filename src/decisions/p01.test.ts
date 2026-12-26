// P-01 — every release ships the newest version of the calendar library that runs with the ioBroker standard valid at the
// time, fixed inside the adapter package; the settings page computes with exactly the same version; new holiday data
// comes with an adapter update only.
// (Which version is the newest only npm knows, and a guard has no network: `npm run update:date-holidays` picks it.)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface Locked {
  version: string;
  engines?: { node?: string };
}

/**
 * A JSON file of the adapter.
 *
 * @param parts its path from the adapter folder
 * @returns the content
 */
function readJson(...parts: string[]): unknown {
  return JSON.parse(readFileSync(join(process.cwd(), ...parts), "utf8"));
}

/**
 * A package as a lock file holds it — what `npm ci` installs, and so what a release packs or bundles.
 *
 * @param name the package name
 * @param folder the folder of the lock file, from the adapter folder
 * @returns its entry
 */
function locked(name: string, ...folder: string[]): Locked {
  return (readJson(...folder, "package-lock.json") as { packages: Record<string, Locked> }).packages[
    `node_modules/${name}`
  ];
}

/**
 * The lowest Node.js major a package runs with.
 *
 * @param pkg the package
 * @returns the major of its `engines.node` range (`>=22`, `>=12.0.0`)
 */
function lowestNode(pkg: Locked): number {
  return Number(/^>=\s*(\d+)/.exec(pkg.engines?.node ?? "")?.[1]);
}

describe("P-01 the calendar library travels inside the adapter package", () => {
  it("P-01: the shipped version runs with the lowest Node.js version of the ioBroker standard", () => {
    // ioBroker's own test package names the lowest Node.js version an adapter has to run with.
    expect(lowestNode(locked("date-holidays"))).toBeLessThanOrEqual(lowestNode(locked("@iobroker/testing")));
  });

  it("P-01: the adapter package carries it, so new holiday data comes with an adapter update only", () => {
    // npm packs a bundled dependency with everything it needs; without it every installation would fetch its own version.
    const { bundleDependencies } = readJson("package.json") as { bundleDependencies?: string[] };
    expect(bundleDependencies ?? []).toContain("date-holidays");
  });

  it("P-01: the settings page computes with exactly that version", () => {
    expect(locked("date-holidays", "src-admin").version).toBe(locked("date-holidays").version);
  });
});
