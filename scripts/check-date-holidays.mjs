#!/usr/bin/env node
// Developer tool (`npm run update:date-holidays`): bring the bundled `date-holidays` to the newest release
// that runs on the adapter's Node floor AND
// keep the admin card's bundled copy in lockstep with the runtime's. Not a release hook: the release
// hook runs AFTER the pre-run proved the tree, so nothing there may change it (fleet rule, round 44).
// The release run's npm update (phase C) lifts date-holidays like every dependency; when the card's
// pin does not follow, date-holidays-currency.test.ts turns the pre-run red — this is the fix.
//
// date-holidays ships holiday DATA (new countries, changed dates, corrected classifications) in
// every kind of release, so a release that ships an older copy ships wrong holidays.
//
// Currency (krobi 2026-09-04: "immer die aktuelle Release-Version eingepackt"; 2026-12-17 13:45 "ja ok"
// to the newest version that runs on the supported Node): this tool INSTALLS the newest release whose
// `engines.node` the adapter's own floor satisfies — including a new major. npm's `latest` alone is not
// enough: date-holidays 4.x demands Node >= 26, and the ioBroker test action and @iobroker/testing
// install with engine-strict, so a release with it is red on every supported Node below that (measured
// 2026-12-17, PR #72). Step 4 below runs `npm test` against the new library right after, so an API
// break shows at once.
//
// The releases npm lists stand with their `engines.node` in src/lib/date-holidays-releases.json, checked in so that
// the guard of sealed decision P-01 judges the choice without a network. This tool keeps the list; a
// release newer than the one `upstream.json` names as reviewed (`verified`) stops it before anything changes.
//
// Parity (the reason this gate touches src-admin): the admin card (src-admin) bundles its OWN
// date-holidays at build time and computes the country/state/region cascade + live preview from
// it, while the runtime uses the root-installed copy. src-admin is exact-pinned and ignored by
// dependabot, so it never moves on its own — if the two drift the card can offer a scope the
// runtime doesn't compute. This gate pins src-admin to the version the runtime actually resolves
// and installs it, so the shipped card always sees the same holiday data. The independent guard
// src/lib/date-holidays-currency.test.ts fails CI if this ever drifts.
//
// The adapter ships the library in its own npm package (bundleDependencies), so the packages it computes
// with must match the card's as well: step 3 lifts both sides to the newest version their ranges allow.
//
// Rebuild (step 4): after a bump the tracked card bundle in admin/custom/ still carries the old data.
// Only when this tool actually changed a version does it re-run the tests and rebuild the card; an
// up-to-date run changes nothing and costs nothing.
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dateHolidaysTree } from "../test/date-holidays-tree.mjs";

const requireFrom = createRequire(import.meta.url);
// require, not import: for a .ts file in a package without a "type" field import prints a warning (Node 22.22).
const { floorMajor, newestRunningOn } = requireFrom("../src/lib/date-holidays-version.ts");
const adapterRoot = fileURLToPath(new URL("..", import.meta.url));

/**
 * The date-holidays version this repository currently resolves.
 *
 * @returns the installed version, read fresh from disk (the require cache is bypassed so the
 *   value is correct after an install in the same run)
 */
function readInstalled() {
  const pkgPath = requireFrom.resolve("date-holidays/package.json");
  return JSON.parse(readFileSync(pkgPath, "utf8")).version;
}

// --- 1. currency: install the newest release that runs on the adapter's Node floor ---
const npmView = args => execSync(`npm view ${args}`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
let installed = readInstalled();
let latest;
let changed = false;
const adapterEngines = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"))
  .engines?.node;
const adapterMajor = floorMajor(adapterEngines ?? "");
if (adapterMajor === undefined) {
  console.error(
    `✗ package.json engines.node "${adapterEngines}" is not of the form ">=N" — cannot judge date-holidays.`,
  );
  process.exit(1);
}
const listPath = fileURLToPath(new URL("../src/lib/date-holidays-releases.json", import.meta.url));
const listed = readFileSync(listPath, "utf8");
let releases;
try {
  const known = JSON.parse(listed);
  // A published release keeps its engines, so npm is asked for the new ones only.
  releases = Object.fromEntries(
    JSON.parse(npmView("date-holidays versions --json")).map(v => [
      v,
      known[v] ?? npmView(`date-holidays@${v} engines.node`).trim(),
    ]),
  );
} catch (e) {
  console.warn(`⚠️  Could not query npm for the date-holidays releases (${e.message}). Skipping currency check.`);
}
if (releases) {
  const versions = Object.keys(releases);
  const { verified } = JSON.parse(readFileSync(fileURLToPath(new URL("../upstream.json", import.meta.url)), "utf8"));
  const newest = newestRunningOn(versions, () => "", adapterMajor);
  if (newest !== verified) {
    console.error(
      `✗ date-holidays ${newest} is out, upstream.json names ${verified} as reviewed — review the new release, ` +
        `raise "verified", then re-run.`,
    );
    process.exit(1);
  }
  const list = `${JSON.stringify(releases, null, 2)}\n`;
  if (list !== listed) {
    writeFileSync(listPath, list);
    console.log(
      "✓ src/lib/date-holidays-releases.json updated — 'git add src/lib/date-holidays-releases.json' before commit.",
    );
  }
  latest = newestRunningOn(
    versions,
    v => releases[v],
    adapterMajor,
    (v, engines) =>
      console.log(`· date-holidays ${v} needs Node ${engines}, the adapter supports >=${adapterMajor} — skipped.`),
  );
}
if (latest && installed !== latest) {
  console.log(
    `↻ date-holidays ${installed} → ${latest} (a release always ships the newest data that runs on Node >=${adapterMajor}).`,
  );
  try {
    execSync(`npm install date-holidays@${latest} --save`, { cwd: adapterRoot, stdio: "inherit" });
  } catch (e) {
    console.error(
      `✗ Could not install date-holidays@${latest}: ${e.message}\n` +
        `  A release must not ship older holiday data. Fix the install, then re-run.`,
    );
    process.exit(1);
  }
  installed = readInstalled();
  if (installed !== latest) {
    console.error(`✗ date-holidays is still ${installed} after installing ${latest} — aborting.`);
    process.exit(1);
  }
  changed = true;
  console.log(`✓ date-holidays updated to ${installed}.`);
} else if (latest) {
  console.log(`✓ date-holidays is up to date (${installed}).`);
}

// --- 2. raise the DECLARED floor in package.json to the installed version ---
// The floor names the version the release ships (sealed decision P-01). Before the library travelled in
// the adapter's package it was the only thing that moved an existing installation: measured 2026-09-04,
// a server still ran 3.30.2 while this repo was six data releases ahead.
const rootPkgPath = fileURLToPath(new URL("../package.json", import.meta.url));
const rootSrc = readFileSync(rootPkgPath, "utf8");
const floorRe = /("date-holidays":\s*")([^"]+)(")/;
const declaredFloor = rootSrc.match(floorRe)?.[2];
if (declaredFloor === undefined) {
  console.error("✗ Could not find the date-holidays dependency in package.json.");
  process.exit(1);
}
const wantedFloor = `^${installed}`;
if (declaredFloor !== wantedFloor) {
  console.log(`↻ Raising the declared date-holidays floor ${declaredFloor} → ${wantedFloor} (reaches installations).`);
  writeFileSync(rootPkgPath, rootSrc.replace(floorRe, `$1${wantedFloor}$3`));
  console.log(`✓ package.json floor raised to ${wantedFloor} — 'git add package.json' before commit.`);
} else {
  console.log(`✓ declared date-holidays floor is current (${wantedFloor}).`);
}

// --- 3. pin the admin card's bundled date-holidays to the runtime's version ---
const adminPkgPath = fileURLToPath(new URL("../src-admin/package.json", import.meta.url));
const adminSrc = readFileSync(adminPkgPath, "utf8");
const pinRe = /("date-holidays":\s*")([^"]+)(")/;
const adminPinned = adminSrc.match(pinRe)?.[2];
if (adminPinned === undefined) {
  console.error("✗ Could not find the date-holidays pin in src-admin/package.json.");
  process.exit(1);
}
if (adminPinned !== installed) {
  console.log(`↻ Syncing src-admin date-holidays ${adminPinned} → ${installed} (must match the runtime).`);
  writeFileSync(adminPkgPath, adminSrc.replace(pinRe, `$1${installed}$3`));
  execSync("npm install", { cwd: `${adapterRoot}src-admin`, stdio: "inherit" });
  changed = true;
  console.log(`✓ src-admin date-holidays synced to ${installed} — 'git add src-admin/package.json' before commit.`);
} else {
  console.log(`✓ src-admin date-holidays matches the runtime (${installed}).`);
}

// The packages the library computes with: the same versions on both sides.
const treeOf = dir => {
  const lock = JSON.parse(readFileSync(`${adapterRoot}${dir}package-lock.json`, "utf8"));
  return new Map([...dateHolidaysTree(lock)].map(([folder, v]) => [folder.split("node_modules/").pop(), v]));
};
const drift = () => {
  const [runtime, card] = [treeOf(""), treeOf("src-admin/")];
  return [...new Set([...runtime.keys(), ...card.keys()])].filter(name => runtime.get(name) !== card.get(name));
};
const differing = drift();
if (differing.length) {
  console.log(`↻ Aligning what date-holidays computes with: ${differing.join(", ")}.`);
  for (const dir of ["", "src-admin/"]) {
    execSync(`npm update ${differing.join(" ")}`, { cwd: `${adapterRoot}${dir}`, stdio: "inherit" });
  }
  if (drift().length) {
    console.error(`✗ Runtime and card still differ in ${drift().join(", ")} — align them by hand.`);
    process.exit(1);
  }
  changed = true;
  console.log("✓ aligned — 'git add package-lock.json src-admin/package-lock.json' before commit.");
} else {
  console.log("✓ runtime and card compute with the same packages.");
}

// --- 4. after a bump: prove the new library and ship it in the card ---
if (changed) {
  for (const [script, why] of [
    ["test", "the tests against the new holiday data"],
    ["build:admin", "the card bundle with the new holiday data"],
  ]) {
    console.log(`↻ npm run ${script} — ${why}.`);
    try {
      execSync(`npm run ${script}`, { cwd: adapterRoot, stdio: "inherit" });
    } catch (e) {
      console.error(`✗ npm run ${script} failed after the date-holidays update: ${e.message}`);
      process.exit(1);
    }
  }
  console.log("✓ tests green and card rebuilt — 'git add admin/custom' before commit.");
}
