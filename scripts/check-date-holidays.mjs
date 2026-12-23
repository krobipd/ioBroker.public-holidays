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
/**
 * The lowest Node major a `>=X[.Y.Z]` range admits; anything else is not understood.
 *
 * @param range an `engines.node` value
 * @returns the major, or undefined for a form this tool does not read
 */
function floorMajor(range) {
  const m = /^\s*>=\s*v?(\d+)(?:\.\d+){0,2}\s*$/.exec(range);
  return m ? Number(m[1]) : undefined;
}

/**
 * Whether a release with this `engines.node` installs on every Node the adapter supports.
 *
 * @param engines the release's `engines.node`, "" when it declares none
 * @param adapterMajor the lowest Node major the adapter supports
 * @returns true when it installs under engine-strict on that Node
 */
function runsOn(engines, adapterMajor) {
  if (engines === "") {
    return true;
  }
  const needs = floorMajor(engines);
  return needs !== undefined && needs <= adapterMajor;
}

const npmView = args => execSync(`npm view ${args}`, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
let installed = readInstalled();
let latest = null;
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
try {
  const released = JSON.parse(npmView("date-holidays versions --json"))
    .filter(v => /^\d+\.\d+\.\d+$/.test(v))
    .sort((a, b) => {
      const [x, y] = [a, b].map(v => v.split(".").map(Number));
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
    });
  for (const v of released) {
    const engines = npmView(`date-holidays@${v} engines.node`).trim();
    if (runsOn(engines, adapterMajor)) {
      latest = v;
      break;
    }
    console.log(`· date-holidays ${v} needs Node ${engines}, the adapter supports >=${adapterMajor} — skipped.`);
  }
} catch (e) {
  console.warn(`⚠️  Could not query npm for the date-holidays releases (${e.message}). Skipping currency check.`);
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
