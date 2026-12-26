/* global describe, it, before, after */
"use strict";
// test/inventory.js — the adapter's part of the object inventory (round 203, R203-1). The fixed part — every helper,
// every suite, the root hook — is the fleet master test/inventory-core.js, byte-identical in every adapter; this file
// holds only what the adapter knows: the places below, each with its contract, and suites of its own. It calls the
// fixed part once, at its end. Suites of its own go into `suites(suite)` of that call, with `suiteState`/`restoreState`
// for the bindings they write outside a suite (the D06 contract); a helper of the fixed part is read by name —
// `const { NS, dumpObjects } = require("./inventory-core.js");`.
const inventory = require("./inventory-core.js");
// Round 165: every wait of this file through the master's one helper — each is its own line in the D06 protocol
const { waitWindow } = require("./fleet-suites.js");
// Round 165: the hook waitForAdapterWork through the master's measurement — every call is one "work-wait" line of the
// D06 protocol with its seconds
const { workWaitOf } = require("./fleet-suites.js");
const path = require("node:path");
// R203-3: what the adapter's code reads of the fixed part
const { NS } = require("./inventory-core.js");

/** The folder the fixture's calendar publishes under — the standard id of DE/BY, public holidays. */
const CALENDAR_ID = "de-by-public";

/** The five channels every calendar folder holds. */
const CALENDAR_CHANNELS = ["today", "yesterday", "tomorrow", "dayAfterTomorrow", "next"];

/**
 * The twelve states every calendar folder holds, relative to the folder. Written out here: the build's
 * table cannot be required — it loads adapter-core, which ends a process that has no js-controller.
 */
const CALENDAR_STATES = CALENDAR_CHANNELS.flatMap(ch =>
  (ch === "next" ? ["name", "isHoliday", "date", "daysUntil"] : ["name", "isHoliday"]).map(field => `${ch}.${field}`),
);

/**
 * Adapter-specific: make the adapter create every object it can create.
 * This adapter is catalog-driven — no device, no cloud, no message: every calendar of the settings
 * gets the same folder of 17 objects, written by the run itself. Suite 1 waits for the twelve state
 * VALUES of the fixture's calendar, exactly like suite 2 — the folder and its objects come before them.
 *
 * @param {import("@iobroker/testing").IntegrationTestHarness} harness
 */
async function feedFixtures(harness) {
  await waitForAdapterWork(harness);
}

/**
 * Adapter-specific: every object id the fixtures produce — the folder of the fixture's one calendar, its five
 * channels and its twelve states.
 *
 * @returns {string[]} the ids
 */
function expectedObjectIds() {
  const folder = `${NS}${CALENDAR_ID}`;
  return [folder, ...CALENDAR_CHANNELS.map(ch => `${folder}.${ch}`), ...CALENDAR_STATES.map(rel => `${folder}.${rel}`)];
}

/**
 * Adapter-specific: wait until the adapter has really DONE its work on top of the SEEDED tree.
 * Suite 2 only — suite 1 needs nothing beyond feedFixtures. Name it after the adapter's own cycle
 * (parcelapp: `waitForCompletedPoll`); what matters is the criterion, not the name.
 *
 * Suite 2 seeds the previous release's OBJECTS before the start, so a wait that looks for objects
 * — which is exactly what feedFixtures does in suite 1 — is satisfied on its first look, and the
 * assertions run before the adapter has written anything. Suite 1 has the same blind spot wherever
 * ALL objects come from `instanceObjects`: js-controller creates them before `ready` fires, so an
 * object wait proves nothing about the adapter; there suite 1 also waits for a value the adapter
 * itself writes (for example `info.connection`, acknowledged). Measured public-holidays 2026-09-25:
 * with the ready handler never registered, suite 1 stayed green on the object wait alone. Measured parcelapp
 * 2026-09-07 (its first upgrade run): the assertion fired 13 ms after `onReady`, and the adapter's
 * only poll attempt hit the fixture server AFTER `after()` had already closed it. The suite then
 * reported "desc still undefined" for the three datapoints whose description was new — which reads
 * exactly like an adapter that fails to reach existing objects, while in truth nothing had run yet.
 * A catalog adapter, whose feedFixtures is `void harness`, has NO wait here at all.
 *
 * The seed uses `setObjectAsync` — objects only, never a VALUE. State values are therefore the one
 * signal it cannot fake.
 *
 * ⚠️ Cover EVERY object area the suites check, and wait there for the value the cycle writes LAST.
 * The wait ends as soon as every id below has a state; whatever the cycle writes after the last waited
 * id is checked unwaited. Measured on parcelapp 2026-09-25 (CI run 36123917452): the wait watched
 * `.carrier` (written early, per package), `updateSummary` wrote the three `summary.*` values a few
 * milliseconds after the check, and the suite reported "desc still …" only there — green locally,
 * red in CI. A value counts as written once its state exists (`""` included where the adapter really
 * writes it — the seed never writes values).
 *
 * ⚠️ Pick ids the adapter writes UNCONDITIONALLY on every cycle. A value behind a condition hangs
 * the wait until the deadline: parcelapp's `lastUpdated` writes only when the tracking data really
 * changed, and `info.connection` is no substitute either — it flips right after the API call and
 * before the per-device states are written.
 *
 * @param {import("@iobroker/testing").IntegrationTestHarness} harness
 */
const waitForAdapterWork = workWaitOf(async function (harness) {
  // Adapter-specific id set: all twelve states of the fixture's calendar — publishCalendarStates writes
  // every one of them on every run, `next.daysUntil` last. Existence alone is not enough here: the harness's own start
  // test runs the adapter WITHOUT a country first, which publishes the empty result into the same states database
  // (measured 2026-09-25 — the dump ran before this run had published anything). With the fixture's
  // DE/BY a next holiday always exists, so `next.daysUntil > 0` is the one value only a completed run
  // with a country writes.
  const wanted = expectedObjectIds().filter(id => CALENDAR_STATES.some(rel => id === `${NS}${CALENDAR_ID}.${rel}`));
  const last = `${NS}${CALENDAR_ID}.next.daysUntil`;
  let missing = [];
  const written = async () => {
    missing = [];
    for (const id of wanted) {
      const state = await harness.states.getState(id);
      if (!state || state.val === undefined || (id === last && !(Number(state.val) > 0))) {
        missing.push(id);
      }
    }
    return missing.length === 0;
  };
  if (!(await waitWindow("a completed cycle", 60000, written, 250))) {
    throw new Error(
      `no completed cycle — ${missing.length} id(s) without a value, e.g. ${missing.slice(0, 5).join(", ")}`,
    );
  }
});

/**
 * Adapter-specific config the fixtures need: one calendar with a country — without one the adapter
 * publishes an empty result. DE/BY exercises the state level as well; the object catalog itself does
 * not depend on it, which is what keeps two runs byte-identical. Name and id are the automatic ones,
 * exactly what the update builds from the same settings of 0.20.x.
 */
const FIXTURE_NATIVE = {
  calendars: [
    {
      uid: "c1",
      name: "",
      nameAuto: true,
      id: CALENDAR_ID,
      country: "DE",
      state: "BY",
      region: "",
      typePublic: true,
      typeBank: false,
      typeSchool: false,
      typeOptional: false,
      typeObservance: false,
      excludeHolidays: [],
      includeBridgeDays: true,
    },
  ],
  deleteRecordedStates: true,
  deleteRecordedHistory: false,
};

/**
 * Round 113 (krobi 2026-10-14 11:28, every copy improvised its own hook names before): adapter-specific — the `--require`
 * hooks that route the adapter to its fixtures inside its own process (a host, a device address or `fetch` sent to the
 * fixture; a DNS answer), each `path.join(__dirname, "<file>")`. adapterEnv puts them into EVERY start; no suite names
 * a hook of its own. Empty where the adapter reaches its fixtures through its settings alone.
 */
const FIXTURE_HOOKS = [path.join(__dirname, "fixed-clock-hook.cjs")];

/**
 * Round 123 (homeconnect 2026-10-15: the fetch hook widened the request budget in every start, so the limit suites judged
 * a limiter that was switched off): adapter-specific — the `--require` hooks that change only the adapter's own pace (a
 * budget widened so a thousand fixture calls take seconds, not twenty minutes), each `path.join(__dirname, "<file>")`.
 * adapterEnv drops them from the installations the limit tests judge (countThisInstallation); the limit tests then judge
 * only those. B02 (`audit_inventory_fixture_slots`) holds here every fixture hook that names `api-limits.json` or patches
 * module loading; since round 140 the adapter reads its pace from the declaration alone, never from an environment variable.
 */
const PACING_HOOKS = [];

/**
 * Round 113: adapter-specific — the instance's native for one start: FIXTURE_NATIVE, or what this run computes (fixture
 * servers on ports chosen now, a device table built from them), plus what a suite asks for in `extra` (the chosen
 * address, an adapter's own knob). Every suite sets its native through this, nothing else.
 *
 * @param {Record<string, unknown>} [extra] what this suite sets on top
 * @returns {Promise<Record<string, unknown>>} the native for resetInstanceNative
 */
async function fixtureNative(extra = {}) {
  return { ...FIXTURE_NATIVE, ...extra };
}

/**
 * Round 189 (R189-33): adapter-specific like fixtureNative — the native the PREVIOUS release stored for the fixture
 * setup, in the form that release wrote it (its keys and value types: a key this release renames under its old name,
 * a key this release adds left out), so the upgrade suite starts on the settings of an existing installation and this
 * release's settings move (`migrateNativeKeys`, master native-key-migration.ts) runs on them. resetInstanceNative nulls
 * every key it does not name. Where the release moves no setting it is the fixture native; where it moves one, B02
 * (`audit_inventory_plays_the_host`) refuses that default.
 *
 * @returns {Promise<Record<string, unknown>>} the native for the upgrade suite's resetInstanceNative
 */
async function previousNative() {
  // 0.20.0 kept the one calendar the whole instance was in ten keys of its own (its io-package.json native) — the
  // fixture's calendar in that form; the takeover moves it into the first entry of the calendar list.
  const {
    country,
    state,
    region,
    typePublic,
    typeBank,
    typeSchool,
    typeOptional,
    typeObservance,
    excludeHolidays,
    includeBridgeDays,
  } = FIXTURE_NATIVE.calendars[0];
  return {
    country,
    state,
    region,
    typePublic,
    typeBank,
    typeSchool,
    typeOptional,
    typeObservance,
    excludeHolidays,
    includeBridgeDays,
  };
}

/**
 * Round 66 (reported by dl-manager): every datapoint of the previous release this release moves under a new id —
 * previous full id → current full id (adapter-specific like FIXTURE_NATIVE, may be computed). The recording is the
 * user's and goes on with the moved datapoint (krobi 2026-09-02); the upgrade suite checks that it arrived there.
 * Round 189 (R189-32): a move runs through the fleet master src/lib/datapoint-move.ts (`moveDatapoints`, and
 * `resumeMoves` in the start) — the upgrade suite checks the series under the old id, the value with its ack, ts, lc and
 * q, and a move that stopped after its first new datapoint (seedPrevious).
 */
const MOVES = Object.fromEntries(CALENDAR_STATES.map(rel => [`${NS}${rel}`, `${NS}${CALENDAR_ID}.${rel}`]));

/**
 * Round 87: adapter-specific like FIXTURE_NATIVE — the states that show an outage of EVERY counterpart, each with the
 * value it takes then (ids without the namespace, e.g. `{ "info.connection": false }` plus each device's reachability).
 * The return is shown once each has its value from before the cut again. Keep the fixture's cycles short through
 * FIXTURE_NATIVE: the outage holds for several of them. Round 96: these are the ONLY states whose value may change while
 * the counterpart is gone — every state that shows the outage belongs here (each device's reachability, a rollup such as
 * `devicesOnline`, a cloud flag); every other value stays as it was.
 */
/** @type {Record<string, unknown>} */
const OUTAGE_SHOWN = {};

/**
 * Round 104: adapter-specific like FIXTURE_NATIVE — for an adapter with a diagnostics report, every value the fixtures
 * give that is the user's own and must never stand in a report in plain text: the names a user gives (DB-05, krobi
 * 2026-10-06 15:20: replace the input names a user sets, 17:21: the newer decision holds), account names, tokens and
 * serial numbers (DB-04, krobi 2026-09-22 19:42: the report keeps the privacy it promises). Each value stands in a fixture
 * file under test/ (B02 checks it), so the list cannot name something the run never sees.
 */
const REPORT_PERSONAL = [];

/**
 * Round 104: adapter-specific like FIXTURE_NATIVE — the writable states (ids below the namespace) that are the adapter's
 * own setting and never go to a counterpart, so `ack: true` right away is right for them. Every other writable state
 * stays unconfirmed while no counterpart answers (krobi 2026-10-07 15:54: never `ack: true` unless the device confirmed).
 * B02 checks each id is a writable state of the inventory.
 */
const LOCAL_STATES = [];

/**
 * Round 107 (krobi 2026-10-08 09:31, an exception to the fleet rule for one adapter: "in this particular case a small
 * exception"): adapter-specific like LOCAL_STATES — the writable states (ids below the namespace, `*` for one
 * segment) whose protocol has no answer from the device at all, so a command that went out without waiting for an answer
 * may be confirmed. Only what krobi granted: B02 checks every pattern against `commandConfirmation.sendOnly.states` in the
 * adapter's decision register (gate A14) and that it matches a writable state of the inventory; without that grant the
 * list stays empty.
 */
const SEND_CONFIRMED = [];

/**
 * Round 87 (krobi 2026-10-03 00:04: "KEIN adapter jemals darf info schreiben"): adapter-specific like feedFixtures —
 * make the adapter meet a device, account or entry whose name is `info`, and wherever the adapter builds an id from
 * something a device or service reports (a model, a type, a host), one that reports `info` there; the same way
 * feedFixtures feeds, and wait until the adapter has handled it. The suite "a name that is the adapter's own" then
 * checks that `info` and everything below it are still the adapter's own objects. Required wherever the manifest declares
 * an `info` object.
 *
 * @param {import("@iobroker/testing").IntegrationTestHarness} harness
 */
async function feedReservedNames(harness) {}

/**
 * Round 173: adapter-specific like FIXTURE_NATIVE — the native fields the adapter stores encrypted with its installation's
 * secret (encrypt(); a test writes that form with harness.encryptValue()). Their cipher differs from controller to controller; dumpObjects writes
 * ENCRYPTED_MARKER in their place (maskEncrypted). Empty where the adapter encrypts nothing. What goes into a file in
 * the instance data folder instead says CLAUDE_PATTERNS.md, section native „Wohin“.
 *
 * @type {string[]}
 */
const ENCRYPTED_NATIVE = [];

/**
 * Round 67 (reported by dl-manager): adapter-specific like feedFixtures. The previous release's dump carries
 * ENCRYPTED_MARKER wherever the adapter stored a secret encrypted with its installation's secret — no other controller
 * can read that cipher. Put a working secret back into every such seeded object, the fixture's value in the form the
 * adapter stores it (encrypted like the adapter does, e.g. with harness.encryptValue()), so the upgrade starts on objects the
 * adapter can use. The same holds for whatever else the dump flattened in a seeded object (an id or a value it
 * replaced by a stable stand-in): put back the form the PREVIOUS release wrote — never the form this version migrates
 * to, that step is what the upgrade proves. Empty where the dump masks and flattens nothing.
 *
 * @param {import("@iobroker/testing").IntegrationTestHarness} harness
 */
async function restoreMaskedSecrets(harness) {}

/**
 * Round 75 (reported by dl-manager): adapter-specific like feedFixtures. The previous release's dump carries objects
 * only; what that release kept in the instance data folder (utils.getAbsoluteInstanceDataDir — a store file, a cache,
 * a credential file) is not in it, and clearInstanceData has just emptied the folder. Write here what the previous
 * release left there for the fixture setup, in its format, into the instance data folder under the harness test
 * directory (the same folder clearInstanceData empties), so the upgrade starts where a real installation stands.
 * Empty only where the adapter declares no common.dataFolder (it writes nothing there); with the declaration B02
 * requires a body.
 *
 * @param {import("@iobroker/testing").IntegrationTestHarness} harness
 * @param {object} previous the previous release's dump
 */
async function seedInstanceData(harness, previous) {}

/**
 * Round 171 (reported by yamaha): adapter-specific like feedFixtures. Since round 170 a configured installation holds
 * its devices as own objects, not in the instance native (CLAUDE_PATTERNS.md § native „Wohin“) — the fixture native
 * alone starts an adapter without devices, or on the migration path of an older release. Write here the objects the
 * fixture setup holds before its first start (the device objects in the form this release stores them, e.g. with
 * harness.objects.setObjectAsync), so every fresh suite starts where a configured installation stands. Called right
 * after resetInstanceNative before every fresh start — never in the upgrade suite (seedPrevious lays its state) and
 * never on a running installation. Empty where the adapter's configuration is its native.
 *
 * @param {import("@iobroker/testing").IntegrationTestHarness} harness
 */
async function seedInstanceObjects(harness) {}

inventory({
  ENCRYPTED_NATIVE,
  FIXTURE_HOOKS,
  FIXTURE_NATIVE,
  LOCAL_STATES,
  MOVES,
  OUTAGE_SHOWN,
  PACING_HOOKS,
  REPORT_PERSONAL,
  SEND_CONFIRMED,
  expectedObjectIds,
  feedFixtures,
  feedReservedNames,
  fixtureNative,
  previousNative,
  restoreMaskedSecrets,
  seedInstanceData,
  seedInstanceObjects,
  waitForAdapterWork,
});
