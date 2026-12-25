// P-01 — every release ships the newest version of the calendar library that runs with the ioBroker standard valid at the
// time, fixed inside the adapter package; the settings page computes with exactly the same version; new holiday data
// comes with an adapter update only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface Pkg {
  version: string;
  engines: { node: string };
  dependencies: Record<string, string>;
  bundleDependencies?: string[];
}

function readPackage(...parts: string[]): Pkg {
  return JSON.parse(readFileSync(join(process.cwd(), ...parts, "package.json"), "utf8")) as Pkg;
}

/**
 * The lowest Node.js major a package runs with.
 *
 * @param pkg the package.json
 * @returns the major of its `engines.node` range (`>=22`, `>=12.0.0`)
 */
function lowestNode(pkg: Pkg): number {
  return Number(/^>=\s*(\d+)/.exec(pkg.engines.node)?.[1]);
}

const adapter = readPackage();
const library = readPackage("node_modules", "date-holidays");

describe("P-01 the calendar library travels inside the adapter package", () => {
  it("P-01: the version the adapter declares is the one the release ships", () => {
    expect(adapter.dependencies["date-holidays"]).toBe(`^${library.version}`);
  });

  it("P-01: it runs with the Node.js version the adapter supports at least", () => {
    expect(lowestNode(library)).toBeLessThanOrEqual(lowestNode(adapter));
  });

  it("P-01: the adapter package carries it, so new holiday data comes with an adapter update only", () => {
    // npm packs a bundled dependency with everything it needs; without it every installation would fetch its own version.
    expect(adapter.bundleDependencies ?? []).toContain("date-holidays");
  });

  it("P-01: the settings page computes with exactly that version", () => {
    expect(readPackage("src-admin").dependencies["date-holidays"]).toBe(library.version);
  });
});
