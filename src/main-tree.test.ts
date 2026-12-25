/**
 * The start moves the tree before it publishes (calendar-tree.ts, fleet move master): the tree of
 * 0.20.x into the first calendar's folder, a folder to its calendar's new id, a move an earlier start
 * left unfinished — on the fleet FakeAdapter, which keeps objects and values as js-controller does.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@iobroker/adapter-core", async () => {
  const { FakeAdapter } = await import("./lib/adapter-fake.js");
  return {
    Adapter: FakeAdapter,
    I18n: { init: vi.fn(() => Promise.resolve()), getTranslatedObject: (key: string) => ({ en: key }) },
  };
});

import { type FakeAdapter, FakeTermination } from "./lib/adapter-fake";
import { REPORT_MS } from "./lib/object-removal";
import { CALENDAR_CHANNELS, CALENDAR_OBJECTS } from "./lib/state-publisher";
import * as mainModule from "./main";

const NS = "public-holidays.0";
/** A write and a change of value in the past, in milliseconds as the states database keeps them. */
const TS = 1_765_000_000_000;
const LC = 1_764_000_000_000;

/** What a calendar without any holiday type publishes (K9): the same every day. */
const NO_HOLIDAY: Record<string, unknown> = { name: "", isHoliday: false, date: "", daysUntil: 0 };

/**
 * The settings of an instance with one calendar that holds no holiday type — its values never change.
 *
 * @param calendar uid and id of the calendar
 * @param calendar.uid its uid
 * @param calendar.id its id
 * @returns the instance settings
 */
function settings(calendar: { uid: string; id: string }): Record<string, unknown> {
  return {
    calendars: [{ ...calendar, name: "Test", nameAuto: false, country: "DE", typePublic: false }],
    deleteRecordedStates: true,
    deleteRecordedHistory: false,
  };
}

/**
 * Every object and value of one calendar under a root, the values as a calendar without holidays left
 * them at {@link TS}; `today.isHoliday` recorded by history.0.
 *
 * @param stub the adapter
 * @param root the id the channels hang below, "" for the instance itself
 * @param q the quality every value carries
 */
function seedCalendar(stub: FakeAdapter, root: string, q = 0): void {
  const base = root ? `${NS}.${root}` : NS;
  for (const o of CALENDAR_OBJECTS) {
    const id = `${base}.${o.rel}`;
    const custom = o.rel === "today.isHoliday" ? { custom: { "history.0": { enabled: true } } } : {};
    stub.objects.set(id, { _id: id, type: o.type, common: { ...o.common, name: o.rel, ...custom }, native: {} });
    if (o.type === "state") {
      stub.states.set(id, { val: NO_HOLIDAY[o.rel.split(".")[1]], ack: true, ts: TS, lc: LC, q });
    }
  }
}

/**
 * The settings of 0.20.0 as the inventory's upgrade suite stores them (previousNative, then resetInstanceNative): the
 * keys of that release's manifest, every key this release added null.
 */
const PREVIOUS_NATIVE: Record<string, unknown> = {
  country: "DE",
  state: "BY",
  region: "",
  typePublic: true,
  typeBank: false,
  typeSchool: false,
  typeOptional: false,
  typeObservance: false,
  excludeHolidays: [],
  includeBridgeDays: false,
  calendars: null,
  deleteRecordedStates: null,
  deleteRecordedHistory: null,
};

/**
 * A start of the adapter.
 *
 * @param prepare fills settings and database before the start
 * @returns the adapter after the start
 */
async function start(prepare: (stub: FakeAdapter) => void): Promise<FakeAdapter> {
  const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
  stub.objects.set(`system.adapter.${NS}`, {
    type: "instance",
    common: { mode: "schedule", schedule: "0 0 * * *" },
    native: {},
  });
  prepare(stub);
  await stub.emit("ready");
  return stub;
}

/**
 * The ids of the adapter's own tree, without the namespace.
 *
 * @param stub the adapter
 * @returns the relative ids, sorted
 */
function ownIds(stub: FakeAdapter): string[] {
  return [...stub.objects.keys()]
    .filter(id => id.startsWith(`${NS}.`))
    .map(id => id.slice(NS.length + 1))
    .sort();
}

/**
 * The info lines of a start.
 *
 * @param stub the adapter
 * @returns their texts
 */
function infos(stub: FakeAdapter): string[] {
  return stub.lines.filter(l => l.level === "info").map(l => l.message);
}

/** The lines of the fleet move master for the tree of 0.20.x: one per channel. */
const LEGACY_MOVES = CALENDAR_CHANNELS.map(ch => `Moved ${NS}.${ch} → ${NS}.de-by-public.${ch}`);

const STATES = CALENDAR_OBJECTS.filter(o => o.type === "state").map(o => o.rel);

describe("the start moves the tree before it publishes", () => {
  it("the update start moves the tree of 0.20.x into the first calendar's folder, values and recording kept", async () => {
    const stub = await start(s => {
      s.config = settings({ uid: "c1", id: "de-by-public" });
      seedCalendar(s, "");
    });
    expect(ownIds(stub)).toEqual(["de-by-public", ...CALENDAR_OBJECTS.map(o => `de-by-public.${o.rel}`)].sort());
    for (const rel of STATES) {
      // a value that did not change is neither moved as new nor written again by the run
      expect(stub.states.get(`${NS}.de-by-public.${rel}`), rel).toMatchObject({ ack: true, ts: TS, lc: LC });
    }
    const custom = (stub.objects.get(`${NS}.de-by-public.today.isHoliday`)?.common as { custom?: unknown }).custom;
    expect(custom).toEqual({ "history.0": { enabled: true, aliasId: `${NS}.today.isHoliday` } });
    expect(stub.objects.get(`${NS}.de-by-public`)).toMatchObject({ type: "folder", native: { uid: "c1" } });
    expect(infos(stub).filter(l => l.startsWith("Moved"))).toEqual(LEGACY_MOVES);
    expect(stub.termination?.exitCode ?? 0).toBe(0);
  });

  it("a second start moves and writes nothing", async () => {
    const stub = await start(s => {
      s.config = settings({ uid: "c1", id: "de-by-public" });
      seedCalendar(s, "");
    });
    const own = (): string =>
      JSON.stringify([
        [...stub.objects].filter(([id]) => id.startsWith(`${NS}.`)),
        [...stub.states].filter(([id]) => id.startsWith(`${NS}.`)),
      ]);
    const before = own();
    stub.lines.length = 0;
    await stub.emit("ready");
    expect(own()).toBe(before);
    expect(infos(stub).filter(l => l.startsWith("Moved"))).toEqual([]);
  });

  it("a calendar with a new id takes its folder along", async () => {
    const stub = await start(s => {
      s.config = settings({ uid: "c1", id: "cal" });
      s.objects.set(`${NS}.old`, { type: "folder", common: { name: "Test" }, native: { uid: "c1" } });
      seedCalendar(s, "old");
    });
    expect(ownIds(stub).filter(id => id.startsWith("old"))).toEqual([]);
    expect(stub.states.get(`${NS}.cal.next.date`)).toMatchObject({ val: "", ts: TS, lc: LC });
    expect(infos(stub)).toContain(`Moved ${NS}.old → ${NS}.cal`);
  });

  it("a move an earlier start left unfinished is completed before the tree is read", async () => {
    const stub = await start(s => {
      s.config = settings({ uid: "c1", id: "cal" });
      s.objects.set(`${NS}.old`, {
        type: "folder",
        common: { name: "Test" },
        native: { uid: "c1", movingTo: `${NS}.cal` },
      });
      seedCalendar(s, "old");
    });
    expect(ownIds(stub).filter(id => id.startsWith("old"))).toEqual([]);
    expect(stub.objects.get(`${NS}.cal`)?.native).toEqual({ uid: "c1" });
    expect(stub.states.get(`${NS}.cal.today.name`)).toMatchObject({ val: "", ts: TS, lc: LC });
    expect(infos(stub)).toContain(`Moved ${NS}.old → ${NS}.cal`);
  });

  it("the update from 0.20.0 as the upgrade suite plays it: the settings first, the tree on the restart", async () => {
    const stub = await start(s => {
      s.config = structuredClone(PREVIOUS_NATIVE);
      s.objects.get(`system.adapter.${NS}`)!.native = structuredClone(PREVIOUS_NATIVE);
      seedCalendar(s, "", 0x40);
    });
    // the first start takes the settings over in one write and stands down — the tree waits for the restart
    const native = stub.objects.get(`system.adapter.${NS}`)!.native as Record<string, unknown>;
    expect((native.calendars as Array<Record<string, unknown>>).map(c => c.id)).toEqual(["de-by-public"]);
    expect(native.country).toBeNull();
    expect(stub.objects.has(`${NS}.today.name`)).toBe(true);

    // the host restarts the instance on its changed settings
    const first = new Map<string, unknown>();
    const write = stub.setState.bind(stub);
    stub.setState = (id: string, state: unknown, ack?: boolean): Promise<unknown> => {
      const full = id.startsWith(`${NS}.`) ? id : `${NS}.${id}`;
      if (!first.has(full)) {
        first.set(full, state);
      }
      return write(id, state, ack);
    };
    stub.config = structuredClone(native);
    stub.lines.length = 0;
    await stub.emit("ready");

    expect(ownIds(stub)).toEqual(["de-by-public", ...CALENDAR_OBJECTS.map(o => `de-by-public.${o.rel}`)].sort());
    for (const rel of STATES) {
      // the first value under the new id is the old one — with its ack, ts, lc and quality
      expect(first.get(`${NS}.de-by-public.${rel}`), rel).toEqual({
        val: NO_HOLIDAY[rel.split(".")[1]],
        ack: true,
        ts: TS,
        lc: LC,
        q: 0x40,
      });
    }
    const custom = (stub.objects.get(`${NS}.de-by-public.today.isHoliday`)?.common as { custom?: unknown }).custom;
    expect(custom).toEqual({ "history.0": { enabled: true, aliasId: `${NS}.today.isHoliday` } });
    expect(infos(stub).filter(l => l.startsWith("Moved"))).toEqual(LEGACY_MOVES);
    expect(stub.termination?.exitCode ?? 0).toBe(0);
  });

  it("a deleted calendar: the run waits for the line that names a recorded datapoint the user keeps", async () => {
    const stub = new mainModule.PublicHolidaysAdapter() as unknown as FakeAdapter;
    for (const [id, common] of Object.entries({
      [`system.adapter.${NS}`]: { mode: "schedule", schedule: "0 0 * * *" },
      "system.adapter.history.0": { getHistory: true },
    })) {
      stub.objects.set(id, { type: "instance", common, native: {} });
    }
    stub.states.set("system.adapter.history.0.alive", { val: true, ack: true, ts: TS, lc: LC, q: 0 });
    stub.config = { ...settings({ uid: "c1", id: "cal" }), deleteRecordedStates: false };
    stub.objects.set(`${NS}.gone`, { type: "folder", common: { name: "Gone" }, native: { uid: "c9" } });
    seedCalendar(stub, "gone");
    const run = stub.emit("ready");
    await vi.waitFor(() => expect(stub.timers.some(t => t.ms > REPORT_MS)).toBe(true));
    expect(stub.stops).toHaveLength(0);
    stub.runTimers();
    await run;
    expect(stub.stops).toHaveLength(1);
    expect(ownIds(stub).filter(id => id.startsWith("gone"))).toEqual(["gone", "gone.today", "gone.today.isHoliday"]);
    expect(infos(stub)).toContain(
      "Kept 1 datapoint the adapter no longer provides, used by history.0: gone.today.isHoliday — please check it manually",
    );
  });

  it("a damaged calendar list leaves even an unfinished move as it is", async () => {
    let stub: FakeAdapter | undefined;
    // a settings error ends the process (failStart, exit code 11) — the fake throws where the real one never returns
    const ended = await start(s => {
      stub = s;
      s.config = { calendars: "broken" };
      s.objects.set(`${NS}.old`, {
        type: "folder",
        common: { name: "Test" },
        native: { uid: "c1", movingTo: `${NS}.cal` },
      });
      seedCalendar(s, "old");
    }).catch((err: unknown) => err);
    expect(ended).toBeInstanceOf(FakeTermination);
    expect((ended as FakeTermination).exitCode).toBe(11);
    expect(ownIds(stub as FakeAdapter)).toEqual(["old", ...CALENDAR_OBJECTS.map(o => `old.${o.rel}`)].sort());
  });
});

describe("a calendar whose move has no free target lives on under its old id", () => {
  const entry = (uid: string, id: string): Record<string, unknown> => ({
    ...(settings({ uid, id }).calendars as Record<string, unknown>[])[0],
  });

  /**
   * Two starts on folders whose values differ from what a run would publish.
   *
   * @param calendars the hand-edited list
   * @param folders folder id → uid of its calendar
   * @returns the adapter and the warnings of the first start
   */
  async function twoStarts(
    calendars: Record<string, unknown>[],
    folders: Record<string, string>,
  ): Promise<{ stub: FakeAdapter; warnings: string[] }> {
    const stub = await start(s => {
      s.config = { calendars, deleteRecordedStates: true, deleteRecordedHistory: true };
      for (const [id, uid] of Object.entries(folders)) {
        s.objects.set(`${NS}.${id}`, { type: "folder", common: { name: uid }, native: { uid } });
        seedCalendar(s, id);
        s.states.set(`${NS}.${id}.next.name`, { val: `of ${uid}`, ack: true, ts: TS, lc: LC, q: 0 });
      }
    });
    const warnings = stub.lines.filter(l => l.level === "warn").map(l => l.message);
    await stub.emit("ready");
    return { stub, warnings };
  }

  /**
   * Every folder with its uid and the value its calendar left there.
   *
   * @param stub the adapter
   * @returns folder id → uid and value
   */
  function kept(stub: FakeAdapter): Record<string, unknown> {
    return Object.fromEntries(
      ownIds(stub)
        .filter(id => !id.includes("."))
        .map(id => [
          id,
          [
            (stub.objects.get(`${NS}.${id}`)?.native as { uid?: string }).uid,
            (stub.states.get(`${NS}.${id}.next.name`) as { val?: unknown } | undefined)?.val,
          ],
        ]),
    );
  }

  const stays = (from: string, to: string): string =>
    `${NS}.${from} is not moved to ${NS}.${to}, ${NS}.${to} already lives there — ${NS}.${from} stays as it is`;
  /** The first calendar's folder keeps its value, the second one's is published in its old folder. */
  const both = { "aa-public": ["c1", "of c1"], "bb-public": ["c2", ""] };

  it("the calendar in the folder has an invalid id: both folders stay over two starts", async () => {
    const { stub, warnings } = await twoStarts([entry("c1", "BAD ID!"), entry("c2", "aa-public")], {
      "aa-public": "c1",
      "bb-public": "c2",
    });
    expect(kept(stub)).toEqual(both);
    expect(ownIds(stub)).toHaveLength(2 * (CALENDAR_OBJECTS.length + 1));
    expect(warnings.slice(0, 2)).toEqual([
      "Calendar 1 has no valid id ('BAD ID!') — skipped; open the adapter settings",
      stays("bb-public", "aa-public"),
    ]);
    expect(infos(stub).some(l => l.startsWith("bb-public: "))).toBe(true);
  });

  it("both hold the same id, the one without the folder first: both folders stay over two starts", async () => {
    const { stub, warnings } = await twoStarts([entry("c2", "aa-public"), entry("c1", "aa-public")], {
      "aa-public": "c1",
      "bb-public": "c2",
    });
    expect(kept(stub)).toEqual(both);
    expect(warnings.slice(0, 2)).toEqual([
      "Calendar 2 uses the id 'aa-public' of a calendar above it — skipped; open the adapter settings",
      stays("bb-public", "aa-public"),
    ]);
  });

  it("a chain behind the skipped calendar lives on as a whole", async () => {
    const { stub } = await twoStarts(
      [entry("c1", "BAD ID!"), entry("c2", "aa-public"), entry("c3", "bb-public"), entry("c4", "dd-public")],
      { "aa-public": "c1", "bb-public": "c2", "cc-public": "c3", "dd-public": "c4" },
    );
    expect(kept(stub)).toEqual({ ...both, "cc-public": ["c3", ""], "dd-public": ["c4", ""] });
  });

  it("a new calendar without a folder of its own is skipped and named", async () => {
    const { stub, warnings } = await twoStarts([entry("c1", "BAD ID!"), entry("c3", "aa-public")], {
      "aa-public": "c1",
    });
    expect(kept(stub)).toEqual({ "aa-public": ["c1", "of c1"] });
    expect(warnings).toContain(
      "Calendar 2 cannot use the folder 'aa-public', other datapoints already live there — skipped; remove them or correct the calendar list in the adapter settings",
    );
  });

  it("the tree of 0.20.x at a folder the user made there: it is published where it is, over two starts", async () => {
    const stub = await start(s => {
      s.config = settings({ uid: "c1", id: "cal" });
      s.objects.set(`${NS}.cal`, { type: "folder", common: { name: "mine" }, native: {} });
      seedCalendar(s, "");
      s.states.set(`${NS}.next.name`, { val: "old", ack: true, ts: TS, lc: LC, q: 0 });
    });
    await stub.emit("ready");
    expect(ownIds(stub)).toEqual(["cal", ...CALENDAR_OBJECTS.map(o => o.rel)].sort());
    expect(stub.objects.get(`${NS}.cal`)).toMatchObject({ common: { name: "mine" }, native: {} });
    expect(stub.states.get(`${NS}.next.name`)?.val).toBe("");
  });
});

describe("a move that cannot be completed stays open and loses nothing", () => {
  /**
   * An adapter whose database refuses one object, and its first start, which fails on it.
   *
   * @param refused the id below the instance
   * @param prepare fills settings and database before the start
   * @returns the adapter and the switch that lets the object through again
   */
  async function refusing(
    refused: string,
    prepare: (stub: FakeAdapter) => void,
  ): Promise<{ stub: FakeAdapter; repair: () => void }> {
    let stub: FakeAdapter | undefined;
    let broken = true;
    const ended = await start(s => {
      stub = s;
      prepare(s);
      const write = s.setForeignObject.bind(s);
      s.setForeignObject = (id: string, obj: never) =>
        broken && id === `${NS}.${refused}`
          ? Promise.reject(new Error("the objects database is busy"))
          : write(id, obj);
    }).catch((err: unknown) => err);
    expect((ended as FakeTermination).exitCode).toBe(6);
    return { stub: stub as FakeAdapter, repair: () => (broken = false) };
  }

  it("the calendar goes on under its old id until a start completes the move", async () => {
    const { stub, repair } = await refusing("cal.next.date", s => {
      s.config = settings({ uid: "c1", id: "cal" });
      s.objects.set(`${NS}.old`, { type: "folder", common: { name: "Test" }, native: { uid: "c1" } });
      seedCalendar(s, "old");
      s.states.set(`${NS}.old.next.name`, { val: "yesterday's", ack: true, ts: TS, lc: LC, q: 0 });
    });
    await stub.emit("ready");
    expect(ownIds(stub).filter(id => id.startsWith("old"))).toHaveLength(CALENDAR_OBJECTS.length + 1);
    expect(stub.states.get(`${NS}.old.next.name`)?.val).toBe("");
    expect(infos(stub).some(l => l.startsWith("old: "))).toBe(true);

    repair();
    await stub.emit("ready");
    expect(ownIds(stub)).toEqual(["cal", ...CALENDAR_OBJECTS.map(o => `cal.${o.rel}`)].sort());
    expect(stub.objects.get(`${NS}.cal`)?.native).toEqual({ uid: "c1" });
    expect(stub.states.get(`${NS}.cal.next.name`)?.val).toBe("");
    expect(stub.states.get(`${NS}.cal.next.date`)).toMatchObject({ val: "", ts: TS, lc: LC });
  });

  it("a swap that stops halfway: the calendar on its way waits and is named, the other goes on", async () => {
    const list = [
      ...(settings({ uid: "c1", id: "bb" }).calendars as unknown[]),
      ...(settings({ uid: "c2", id: "aa" }).calendars as unknown[]),
    ];
    const { stub, repair } = await refusing("aa.next.date", s => {
      s.config = { ...settings({ uid: "", id: "" }), calendars: list };
      for (const [id, uid] of [
        ["aa", "c1"],
        ["bb", "c2"],
      ]) {
        s.objects.set(`${NS}.${id}`, { type: "folder", common: { name: "Test" }, native: { uid } });
        seedCalendar(s, id);
        s.states.set(`${NS}.${id}.next.name`, { val: `of ${uid}`, ack: true, ts: TS, lc: LC, q: 0 });
      }
    });
    stub.lines.length = 0;
    await stub.emit("ready");
    expect(stub.lines.filter(l => l.level === "warn").map(l => l.message)).toContain(
      "Calendar 1 ('bb') is skipped in this run, the move of its datapoints is not complete yet — the next start tries again",
    );
    expect(stub.states.get(`${NS}.aa_moving.next.name`)?.val).toBe("of c1");
    expect(stub.states.get(`${NS}.bb.next.name`)?.val).toBe("");

    repair();
    await stub.emit("ready");
    const both = ["aa", "bb"].flatMap(id => [id, ...CALENDAR_OBJECTS.map(o => `${id}.${o.rel}`)]);
    expect(ownIds(stub)).toEqual(both.sort());
    expect(stub.objects.get(`${NS}.aa`)?.native).toEqual({ uid: "c2" });
    expect(stub.objects.get(`${NS}.bb`)?.native).toEqual({ uid: "c1" });
    expect(stub.states.get(`${NS}.bb.next.date`)).toMatchObject({ val: "", ts: TS, lc: LC });
  });
});
