import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { dateHolidaysTree } from "../../test/date-holidays-tree.mjs";
import { ADAPTER_DIR, adapterFile } from "../../test/helpers";

// Guards over the one date-holidays the adapter ships — fix each with `npm run update:date-holidays`.
//
// The FLOOR: the declared range names the version this release ships (sealed decision P-01).
//
// The PARITY: the admin card bundles its OWN date-holidays at build time and computes the cascade and
// the live preview from it, while the runtime uses the installed one. src-admin is exact-pinned and
// ignored by dependabot, so the two only stay aligned if something forces it — a drift would let the
// card offer a country/state/region the runtime does not compute.
//
// The SHIPPED COPY: a range alone lets every fresh installation resolve newer holiday data than the card
// carries (measured 2026-12-23 on 0.20.0: card 3.37.0, runtime 3.40.1, 38 of 628 scopes with other public
// holidays). `bundleDependencies` puts the library with everything it computes with into the adapter's
// npm package, so card and runtime compute with the same data until the next adapter release
// (krobi 2026-12-23 11:29).

type Lock = Parameters<typeof dateHolidaysTree>[0];

const json = (rel: string): unknown => JSON.parse(adapterFile(rel));
const version = (rel: string): string | undefined => (json(rel) as { version?: string }).version;
const dependency = (rel: string): string | undefined =>
  (json(rel) as { dependencies?: Record<string, string> }).dependencies?.["date-holidays"];

/**
 * What `npm publish` would put into the package.
 *
 * @returns the paths of all files
 */
function packedFiles(): Set<string> {
  // A list with one entry per package; `Object.values` reads an object keyed by name the same way.
  const out = execSync("npm pack --dry-run --ignore-scripts --json", {
    cwd: ADAPTER_DIR,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
  });
  const [pack] = Object.values(JSON.parse(out) as Record<string, { files: { path: string }[] }>);
  return new Set(pack.files.map(f => f.path));
}

/**
 * Folder → version as package name → version: the two installations may nest a package differently.
 *
 * @param entries folder and version of each package
 * @returns the versions by package name
 */
function byName(entries: Iterable<[string, string | undefined]>): Record<string, string | undefined> {
  return Object.fromEntries([...entries].map(([folder, v]) => [folder.split("node_modules/").pop() ?? "", v]));
}

describe("date-holidays currency", () => {
  const installed = version("node_modules/date-holidays/package.json");
  const shipped = [...dateHolidaysTree(json("package-lock.json") as Lock).keys()];

  it("package.json declares the installed version as its floor", () => {
    expect(dependency("package.json")).toBe(`^${installed}`);
  });

  it("it runs on the adapter's own Node floor", () => {
    const major = (rel: string): number =>
      Number(/\d+/.exec((json(rel) as { engines: { node: string } }).engines.node)?.[0]);
    expect(major("node_modules/date-holidays/package.json")).toBeLessThanOrEqual(major("package.json"));
  });

  it("the list of releases names the Node.js version the shipped one declares", () => {
    const { packages } = json("package-lock.json") as { packages: Record<string, { engines?: { node?: string } }> };
    const releases = json("src/lib/date-holidays-releases.json") as Record<string, string>;
    expect(releases[installed ?? ""]).toBe(packages["node_modules/date-holidays"].engines?.node ?? "");
  });

  it("the adapter needs nothing at runtime but the platform and the library", () => {
    const { dependencies } = json("package.json") as { dependencies: Record<string, string> };
    expect(Object.keys(dependencies).sort()).toEqual(["@iobroker/adapter-core", "date-holidays"]);
  });

  it("src-admin pins exactly the date-holidays version the runtime resolves", () => {
    expect(dependency("src-admin/package.json")).toBe(installed);
  });

  it("the npm package carries date-holidays and every package it computes with", { timeout: 60000 }, () => {
    const packed = packedFiles();
    expect(shipped).toContain("node_modules/date-holidays-parser");
    expect(shipped.filter(folder => !packed.has(`${folder}/package.json`))).toEqual([]);
  });

  it("each of them in the version the card computes with", () => {
    // npm packs what is on disk; the card's bundle is built from its lock file.
    expect(byName(shipped.map(folder => [folder, version(`${folder}/package.json`)]))).toEqual(
      byName(dateHolidaysTree(json("src-admin/package-lock.json") as Lock)),
    );
  });
});
