// P-08 — The adapter builds a calendar's folder name from its location and holiday types, for example 'de-by-public'. When
// the user changes the location or the holiday types, this automatic folder name changes too. Once the user has changed
// the folder name in the adapter's settings, it always stays that way until the user changes or clears it; after clearing,
// the adapter builds it again. The datapoints move along with every change of the folder name. The calendar's name is free
// to choose as well. Left empty, it consists of country, state and region, nothing else.
// (That a change in the settings changes the folder name is decided on the card: src-admin/src/decisions/p08.test.tsx.)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@iobroker/adapter-core", async () => {
  const { FakeAdapter } = await import("../lib/adapter-fake.js");
  class StubAdapter extends FakeAdapter {}
  return {
    Adapter: StubAdapter,
    I18n: { init: vi.fn(() => Promise.resolve()), getTranslatedObject: (key: string) => ({ en: key }) },
  };
});

import type { FakeAdapter } from "../lib/adapter-fake";
import * as mainModule from "../main";

type Settings = Record<string, unknown>;

const INSTANCE = "system.adapter.public-holidays.0";
/** A day away from every holiday of Bavaria, so the values do not depend on the day the guard runs. */
const PLAIN_DAY = new Date(2026, 5, 10, 0, 0, 30);
/** When the seeded value last changed, long before the run. */
const LAST_CHANGE = 1_764_000_000_000;

/**
 * The guard's precondition: what only shows that it can run, never what the rule says.
 *
 * @param ok whether it holds
 * @param what what is missing otherwise
 */
function need(ok: unknown, what: string): asserts ok {
  if (!ok) {
    throw new Error(`precondition: ${what}`);
  }
}

/**
 * One start of the adapter on a German system.
 *
 * @param native the instance's settings
 * @param before the adapter of the start before, whose objects and values are still there
 * @returns the adapter after its run
 */
async function start(native: Settings, before?: FakeAdapter): Promise<FakeAdapter> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(PLAIN_DAY);
  try {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    before?.objects.forEach((obj, id) => stub.objects.set(id, obj));
    before?.states.forEach((state, id) => stub.states.set(id, state));
    stub.config = structuredClone(native);
    stub.objects.set(INSTANCE, {
      type: "instance",
      common: { mode: "schedule", schedule: "0 0 * * *" },
      native: structuredClone(native),
    });
    stub.objects.set("system.config", { type: "config", common: { language: "de" }, native: {} });
    let done = false;
    const run = stub.emit("ready").finally(() => (done = true));
    // a run that deletes something waits on a timer for its report
    while (!done) {
      await new Promise(resolve => setImmediate(resolve));
      stub.runTimers();
    }
    await run;
    return stub;
  } finally {
    vi.useRealTimers();
  }
}

/**
 * The folder names below the instance with the name each folder carries.
 *
 * @param stub the adapter after its run
 * @returns folder name → display name
 */
function folders(stub: FakeAdapter): Record<string, unknown> {
  return Object.fromEntries(
    [...stub.objects]
      .filter(([id, obj]) => id.startsWith(`${stub.namespace}.`) && obj.type === "folder")
      .map(([id, obj]) => [id.slice(stub.namespace.length + 1), (obj.common as { name?: unknown }).name]),
  );
}

/**
 * The ids of all datapoints and channels below a folder, relative to it.
 *
 * @param stub the adapter after its run
 * @param folder the folder name
 * @returns the relative ids, sorted
 */
function below(stub: FakeAdapter, folder: string): string[] {
  const prefix = `${stub.namespace}.${folder}.`;
  return [...stub.objects.keys()]
    .filter(id => id.startsWith(prefix))
    .map(id => id.slice(prefix.length))
    .sort();
}

const BAVARIA = { country: "DE", state: "BY", region: "", typePublic: true };
const AUGSBURG = { country: "DE", state: "BY", region: "A", typePublic: true };

describe("P-08 the folder name of a calendar", () => {
  it.each([
    ["country, state and type", BAVARIA, "de-by-public"],
    ["region and several types", { ...AUGSBURG, typeBank: true, typeSchool: true }, "de-by-a-public-bank-school"],
    [
      "every type",
      { ...BAVARIA, typeBank: true, typeSchool: true, typeOptional: true, typeObservance: true },
      "de-by-public-bank-school-optional-observance",
    ],
    ["the country of the system", { country: "", state: "", region: "", typePublic: true }, "system-public"],
    [
      "bridge days and excluded holidays stay out",
      { ...BAVARIA, includeBridgeDays: true, excludeHolidays: ["01-06"] },
      "de-by-public",
    ],
  ])("P-08: the adapter builds it from location and holiday types: %s", async (_what, settings, folder) => {
    // The settings of the single calendar before 0.21 hold no folder name: the adapter has to build it.
    const updated = await start(settings);
    const native = updated.objects.get(INSTANCE)?.native as { calendars?: Settings[] };
    expect(native.calendars?.map(c => c.id)).toEqual([folder]);
  });

  it("P-08: a new instance starts with the folder of its location and type", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "io-package.json"), "utf8")) as {
      native: { calendars: Settings[] };
    };
    const [first] = manifest.native.calendars;
    need(
      first.country === "" && first.typePublic && !first.typeBank,
      "it starts with the system country's public ones",
    );
    expect(first.id).toBe("system-public");
  });

  it("P-08: the datapoints move along when the folder name changes", async () => {
    const calendar = { ...BAVARIA, uid: "a1", name: "Mine", nameAuto: false };
    const first = await start({ calendars: [{ ...calendar, id: "de-by-public" }] });
    const ids = below(first, "de-by-public");
    const recorded = first.objects.get(`${first.namespace}.de-by-public.today.isHoliday`);
    const value = first.states.get(`${first.namespace}.de-by-public.today.isHoliday`);
    need(ids.length > 0 && recorded && value, "the first run created the calendar's datapoints");
    // What a new datapoint would not have: the user's recording and the time of the last change.
    (recorded.common as Settings).custom = { "history.0": { enabled: true } };
    value.lc = LAST_CHANGE;

    const next = await start({ calendars: [{ ...calendar, id: "de-by-public-bank", typeBank: true }] }, first);
    const moved = `${next.namespace}.de-by-public-bank.today.isHoliday`;
    expect(Object.keys(folders(next))).toEqual(["de-by-public-bank"]);
    expect([below(next, "de-by-public"), below(next, "de-by-public-bank")]).toEqual([[], ids]);
    expect(next.objects.get(moved)?.common).toMatchObject({ custom: { "history.0": { enabled: true } } });
    expect(next.states.get(moved)?.lc).toBe(LAST_CHANGE);
  });

  it("P-08: the user's own folder name is taken as it is, the datapoints move there and stay", async () => {
    const calendar = { ...BAVARIA, uid: "a1", name: "Mine", nameAuto: false };
    const first = await start({ calendars: [{ ...calendar, id: "de-by-public" }] });
    const ids = below(first, "de-by-public");
    const value = first.states.get(`${first.namespace}.de-by-public.today.isHoliday`);
    need(ids.length > 0 && value, "the first run created the calendar's datapoints");
    value.lc = LAST_CHANGE;

    const own = await start({ calendars: [{ ...calendar, id: "oma", idAuto: false }] }, first);
    expect(Object.keys(folders(own))).toEqual(["oma"]);
    expect(below(own, "oma")).toEqual(ids);
    expect(own.states.get(`${own.namespace}.oma.today.isHoliday`)?.lc).toBe(LAST_CHANGE);

    const elsewhere = { ...calendar, state: "BE", typeBank: true, id: "oma", idAuto: false };
    expect(Object.keys(folders(await start({ calendars: [elsewhere] }, own)))).toEqual(["oma"]);
  });
});

describe("P-08 the name of a calendar", () => {
  it("P-08: the user's own name is taken as it is", async () => {
    const calendar = { ...BAVARIA, uid: "a1", id: "de-by-public", name: "Oma Erna", nameAuto: false };
    expect(folders(await start({ calendars: [calendar] }))).toEqual({ "de-by-public": "Oma Erna" });
  });

  it("P-08: a new name reaches the folder that is there, an emptied one gives way to the location", async () => {
    const calendar = { ...BAVARIA, uid: "a1", id: "de-by-public", nameAuto: false };
    const first = await start({ calendars: [{ ...calendar, name: "Oma Erna" }] });
    const renamed = await start({ calendars: [{ ...calendar, name: "Opa Kurt" }] }, first);
    expect(folders(renamed)).toEqual({ "de-by-public": "Opa Kurt" });
    const emptied = await start({ calendars: [{ ...calendar, name: "" }] }, renamed);
    expect(folders(emptied)).toEqual({ "de-by-public": "Deutschland · Bayern" });
  });

  it("P-08: left empty it is made of country, state and region, nothing else", async () => {
    const settings = { typeBank: true, typeSchool: true, includeBridgeDays: true, excludeHolidays: ["01-06"] };
    const calendars = [
      { ...BAVARIA, ...settings, uid: "a1", id: "cal-a", name: "", nameAuto: true },
      { ...AUGSBURG, ...settings, uid: "b1", id: "cal-b", name: "", nameAuto: false },
    ];
    expect(folders(await start({ calendars }))).toEqual({
      "cal-a": "Deutschland · Bayern",
      "cal-b": "Deutschland · Bayern · Stadt Augsburg",
    });
  });
});
