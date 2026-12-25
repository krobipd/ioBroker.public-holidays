import { describe, expect, it, vi } from "vitest";

vi.mock("@iobroker/adapter-core", () => ({ I18n: { getTranslatedObject: (key: string) => ({ en: key }) } }));

import { FakeAdapter } from "./adapter-fake";
import {
  type CalendarPlace,
  calendarFolders,
  legacyChannels,
  openMoves,
  reconcileCalendarTree,
  touchesOpen,
} from "./calendar-tree";
import { OLD_ROOT_CHANNELS, treeCalendars } from "./holiday-shared";
import { KnownObjects } from "./known-objects";
import { CALENDAR_CHANNELS, type CalendarFolder } from "./state-publisher";

const NS = "public-holidays.0";
/** A write and a change of value in the past, in milliseconds as the states database keeps them. */
const TS = 1_765_000_000_000;
const LC = 1_764_000_000_000;

/**
 * A tree as the database holds it, read once like the run reads it.
 *
 * @param objects relative id → object
 * @param states relative id → value as stored
 * @returns the adapter and its loaded store
 */
async function tree(
  objects: Record<string, unknown>,
  states: Record<string, { val: unknown; ack: boolean; ts: number; lc: number; q: number }> = {},
): Promise<{ adapter: FakeAdapter; known: KnownObjects }> {
  const adapter = new FakeAdapter({
    name: "public-holidays",
    config: { deleteRecordedStates: true, deleteRecordedHistory: false },
    objects,
  });
  for (const [id, state] of Object.entries(states)) {
    adapter.states.set(`${NS}.${id}`, { ...state });
  }
  const known = new KnownObjects(adapter);
  await known.load();
  return { adapter, known };
}

const folder = (uid?: string): Record<string, unknown> => ({
  type: "folder",
  common: { name: "x" },
  native: uid === undefined ? {} : { uid },
});
const channel = { type: "channel", common: { name: "x" }, native: {} };
const state = {
  type: "state",
  common: { name: "x", type: "string", role: "text", read: true, write: false },
  native: {},
};

/**
 * The ids below the instance, without the namespace.
 *
 * @param adapter the adapter
 * @returns the relative ids, sorted
 */
function ids(adapter: FakeAdapter): string[] {
  return [...adapter.objects.keys()]
    .filter(id => id.startsWith(`${NS}.`))
    .map(id => id.slice(NS.length + 1))
    .sort();
}

/**
 * A calendar whose channels all live below one folder.
 *
 * @param id the folder id
 * @returns the place the pass names
 */
const at = (id: string): CalendarPlace => ({ id, elsewhere: new Map() });

/**
 * The calendars of a run: every one published, the folder named like its id.
 *
 * @param list uid and id of each calendar
 * @returns what the pass takes
 */
function run(list: Array<{ uid: string; id: string }>): {
  calendars: ReturnType<typeof treeCalendars>;
  folders: CalendarFolder[];
} {
  const calendars = treeCalendars(list);
  return { calendars, folders: calendars.map(c => ({ id: c.id, uid: c.uid, name: c.id })) };
}

it("the channels no calendar may be named after are the ones a calendar folder holds", () => {
  expect([...OLD_ROOT_CHANNELS].sort()).toEqual([...CALENDAR_CHANNELS].sort());
});

describe("calendarFolders", () => {
  it("lists the folders directly below the instance that carry a calendar uid", async () => {
    const { known } = await tree({
      "de-public": folder("c1"),
      "de-public.today": channel,
      mine: folder(),
      "deep.down": folder("c7"),
      broken: { type: "folder", native: { uid: 5 } },
    });
    expect(calendarFolders(known, NS)).toEqual([
      { id: "broken", uid: "", former: [] },
      { id: "de-public", uid: "c1", former: [] },
    ]);
  });
});

describe("legacyChannels", () => {
  it("names the channels of 0.20.x directly below the instance, never a folder of the same name", async () => {
    const { known } = await tree({ today: channel, next: channel, tomorrow: folder("c3"), "cal.yesterday": channel });
    expect(legacyChannels(known, NS)).toEqual(["today", "next"]);
  });
});

describe("openMoves and touchesOpen", () => {
  it("keeps the moves that are open, with ids below the instance", () => {
    const resumed = new Map([
      [`${NS}.a`, { objects: 1, values: 0, series: 0, enums: 0 }],
      [`${NS}.b`, { open: true as const, atOldId: true, ids: [`${NS}.b`, `${NS}.c`] }],
    ]);
    expect(openMoves(NS, resumed)).toEqual([{ atOldId: true, ids: ["b", "c"] }]);
  });

  it("an open move holds its ids, what is below them and what is above them", () => {
    const open = [{ atOldId: true, ids: ["today", "cal.today"] }];
    for (const id of ["today", "today.name", "cal.today", "cal.today.name", "cal"]) {
      expect(touchesOpen(open, id), id).toBe(true);
    }
    for (const id of ["todays", "cal.next", "other"]) {
      expect(touchesOpen(open, id), id).toBe(false);
    }
  });
});

describe("reconcileCalendarTree", () => {
  it("removes the folder of a deleted calendar with everything below it", async () => {
    const { adapter, known } = await tree({
      "de-by-public": folder("c1"),
      gone: folder("c9"),
      "gone.next": channel,
      "gone.next.date": state,
    });
    const { calendars, folders } = run([{ uid: "c1", id: "de-by-public" }]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
    expect(changes).toEqual({ homes: [at("de-by-public")], removed: ["gone"] });
    expect(ids(adapter)).toEqual(["de-by-public"]);
  });

  it("moves a folder to its calendar's new id with values, uid and the store forgetting the old ids", async () => {
    const { adapter, known } = await tree(
      { "de-public": folder("c1"), "de-public.next": channel, "de-public.next.date": state },
      { "de-public.next.date": { val: "2026-12-25", ack: true, ts: TS, lc: LC, q: 0 } },
    );
    const { calendars, folders } = run([{ uid: "c1", id: "de-by-public" }]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
    expect(changes).toEqual({ homes: [at("de-by-public")], removed: [] });
    expect(adapter.lines).toEqual([{ level: "info", message: `Moved ${NS}.de-public → ${NS}.de-by-public` }]);
    expect(ids(adapter)).toEqual(["de-by-public", "de-by-public.next", "de-by-public.next.date"]);
    expect(adapter.objects.get(`${NS}.de-by-public`)?.native).toEqual({ uid: "c1" });
    expect(adapter.states.get(`${NS}.de-by-public.next.date`)).toMatchObject({
      val: "2026-12-25",
      ack: true,
      ts: TS,
      lc: LC,
    });
    expect(known.ids().filter(id => id.includes("de-public"))).toEqual([]);
  });

  it("moves a chain in the order that frees each target first", async () => {
    const { adapter, known } = await tree({ x: folder("a"), "x.next": channel, y: folder("b"), "y.next": channel }, {});
    const { calendars, folders } = run([
      { uid: "a", id: "y" },
      { uid: "b", id: "z" },
    ]);
    await reconcileCalendarTree(adapter, known, calendars, folders, []);
    expect(ids(adapter)).toEqual(["y", "y.next", "z", "z.next"]);
    expect(adapter.objects.get(`${NS}.y`)?.native).toEqual({ uid: "a" });
    expect(adapter.objects.get(`${NS}.z`)?.native).toEqual({ uid: "b" });
  });

  it("swaps two folders whose calendars swapped their ids, nothing left aside", async () => {
    const { adapter, known } = await tree(
      { x: folder("a"), "x.next": channel, "x.next.date": state, y: folder("b") },
      { "x.next.date": { val: "a's", ack: true, ts: TS, lc: LC, q: 0 } },
    );
    const { calendars, folders } = run([
      { uid: "a", id: "y" },
      { uid: "b", id: "x" },
    ]);
    await reconcileCalendarTree(adapter, known, calendars, folders, []);
    expect(ids(adapter)).toEqual(["x", "y", "y.next", "y.next.date"]);
    expect(adapter.objects.get(`${NS}.x`)?.native).toEqual({ uid: "b" });
    expect(adapter.states.get(`${NS}.y.next.date`)?.val).toBe("a's");
  });

  it("moves the tree of 0.20.x into the first calendar's folder; a recording goes on under its old id", async () => {
    const recorded = { ...state, common: { ...state.common, custom: { "history.0": { enabled: true } } } };
    const { adapter, known } = await tree(
      { today: channel, "today.isHoliday": recorded, "today.name": state, next: channel, "next.date": state },
      { "today.isHoliday": { val: false, ack: true, ts: TS, lc: LC, q: 0 } },
    );
    const { calendars, folders } = run([{ uid: "c1", id: "de-by-public" }]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
    expect(changes).toEqual({ homes: [at("de-by-public")], removed: [] });
    expect(ids(adapter)).toEqual([
      "de-by-public",
      "de-by-public.next",
      "de-by-public.next.date",
      "de-by-public.today",
      "de-by-public.today.isHoliday",
      "de-by-public.today.name",
    ]);
    expect(adapter.objects.get(`${NS}.de-by-public`)).toMatchObject({ type: "folder", native: { uid: "c1" } });
    const custom = (adapter.objects.get(`${NS}.de-by-public.today.isHoliday`)?.common as { custom: unknown }).custom;
    expect(custom).toEqual({ "history.0": { enabled: true, aliasId: `${NS}.today.isHoliday` } });
    expect(adapter.states.get(`${NS}.de-by-public.today.isHoliday`)).toMatchObject({ val: false, ts: TS, lc: LC });
  });

  it("removes the tree of 0.20.x when the first calendar was deleted", async () => {
    const { adapter, known } = await tree({ today: channel, "today.name": state, other: folder("c2") });
    const { calendars, folders } = run([{ uid: "c2", id: "other" }]);
    expect(await reconcileCalendarTree(adapter, known, calendars, folders, [])).toEqual({
      homes: [at("other")],
      removed: ["today"],
    });
    expect(ids(adapter)).toEqual(["other"]);
  });

  it("leaves a folder and the tree of 0.20.x untouched while their calendar's id cannot be published", async () => {
    const { adapter, known } = await tree({ old: folder("c2"), today: channel });
    const list = [
      { uid: "c1", id: "Not valid" },
      { uid: "c2", id: "" },
    ];
    expect(await reconcileCalendarTree(adapter, known, treeCalendars(list), [], [])).toEqual({
      homes: [],
      removed: [],
    });
    expect(ids(adapter)).toEqual(["old", "today"]);
  });

  it("never touches a folder without a calendar uid or a current folder", async () => {
    const { adapter, known } = await tree({ mine: folder(), "at-bank": folder("c2") });
    const { calendars, folders } = run([{ uid: "c2", id: "at-bank" }]);
    expect(await reconcileCalendarTree(adapter, known, calendars, folders, [])).toEqual({
      homes: [at("at-bank")],
      removed: [],
    });
    expect(ids(adapter)).toEqual(["at-bank", "mine"]);
  });

  it("a folder whose calendar is gone stays for a new calendar that holds its id", async () => {
    const { adapter, known } = await tree({ "de-by-public": folder("c1"), "de-by-public.today": channel });
    const { calendars, folders } = run([{ uid: "c3", id: "de-by-public" }]);
    expect(await reconcileCalendarTree(adapter, known, calendars, folders, [])).toEqual({
      homes: [at("de-by-public")],
      removed: [],
    });
    expect(ids(adapter)).toEqual(["de-by-public", "de-by-public.today"]);
  });

  it("a calendar that moves notes its former ids at the folder", async () => {
    const { adapter, known } = await tree({ de: folder("c1"), "de.today": channel });
    const calendars = treeCalendars([{ uid: "c1", id: "fr", formerIds: ["de"] }]);
    await reconcileCalendarTree(adapter, known, calendars, [{ uid: "c1", id: "fr", name: "fr" }], []);
    expect(adapter.objects.get(`${NS}.fr`)?.native).toEqual({ uid: "c1", formerIds: ["de"] });
  });

  it("a folder that came from another id never lives on for a new calendar, only for one that was there, too", async () => {
    const noted = { type: "folder", native: { uid: "c1", formerIds: ["de", "fr"] } };
    const pass = async (formerIds: string[]): Promise<Awaited<ReturnType<typeof reconcileCalendarTree>>> => {
      const { adapter, known } = await tree({ fr: noted, "fr.today": channel });
      const calendars = treeCalendars([{ uid: "c3", id: "fr", formerIds }]);
      return reconcileCalendarTree(adapter, known, calendars, [{ uid: "c3", id: "fr", name: "fr" }], []);
    };
    expect(await pass([])).toEqual({ homes: [at("fr")], removed: ["fr"] });
    expect(await pass(["de"])).toEqual({ homes: [at("fr")], removed: [] });
  });

  it.each([
    ["where it once was", { de: folder("c2") }, { uid: "c2", id: "de" }],
    [
      "that was there, too, and moved on",
      { at: { type: "folder", native: { uid: "c2", formerIds: ["de"] } } },
      { uid: "c2", id: "at" },
    ],
  ])("what a deleted calendar left stays while a calendar lives %s; no new one takes it", async (_what, living, c2) => {
    const { adapter, known } = await tree({
      ...living,
      fr: { type: "folder", native: { uid: "c1", formerIds: ["de"] } },
      "fr.today": channel,
    });
    const { calendars, folders } = run([c2, { uid: "c3", id: "fr" }]);
    expect(await reconcileCalendarTree(adapter, known, calendars, folders, [])).toEqual({
      homes: [at(c2.id), { reason: "occupied" }],
      removed: [],
    });
    expect(ids(adapter)).toEqual([c2.id, "fr", "fr.today"]);
    expect(adapter.lines.filter(l => l.level === "warn").map(l => l.message)).toEqual([
      `${NS}.fr belongs to a deleted calendar but stays: its recordings may be the same as those of ${NS}.${c2.id} — delete it by hand if you no longer need it`,
    ]);
  });

  it("the folder of a deleted calendar goes when the calendar taking its id brings its own", async () => {
    const { adapter, known } = await tree({
      "at-bank": folder("c2"),
      "at-bank.next": channel,
      "de-by-public": folder("c1"),
      "de-by-public.today": channel,
    });
    const { calendars, folders } = run([{ uid: "c2", id: "de-by-public" }]);
    expect(await reconcileCalendarTree(adapter, known, calendars, folders, [])).toEqual({
      homes: [at("de-by-public")],
      removed: ["de-by-public"],
    });
    expect(ids(adapter)).toEqual(["de-by-public", "de-by-public.next"]);
    expect(adapter.objects.get(`${NS}.de-by-public`)?.native).toEqual({ uid: "c2" });
  });

  it("of two folders with one uid the one at the calendar's id is its own, the other goes", async () => {
    const { adapter, known } = await tree({
      a: folder("c1"),
      "a.today": channel,
      cal: folder("c1"),
      "cal.next": channel,
    });
    const { calendars, folders } = run([{ uid: "c1", id: "cal" }]);
    expect(await reconcileCalendarTree(adapter, known, calendars, folders, [])).toEqual({
      homes: [at("cal")],
      removed: ["a"],
    });
    expect(ids(adapter)).toEqual(["cal", "cal.next"]);
  });

  it("a folder whose uid is empty belongs to no calendar and goes", async () => {
    const { adapter, known } = await tree({ odd: { type: "folder", native: { uid: "" } } });
    const { calendars, folders } = run([{ uid: "c1", id: "cal" }]);
    expect((await reconcileCalendarTree(adapter, known, calendars, folders, [])).removed).toEqual(["odd"]);
  });

  it("a folder at an id something else holds stays, its calendar lives on there", async () => {
    // the user's own folder, a foreign object that is no folder, and only children without a root
    const taken: Array<Record<string, unknown>> = [{ cal: folder() }, { cal: state }, { "cal.mine": state }];
    for (const there of taken) {
      const { adapter, known } = await tree({ ...there, old: folder("c1"), "old.next": channel });
      const { calendars, folders } = run([{ uid: "c1", id: "cal" }]);
      const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
      expect(changes).toEqual({ homes: [at("old")], removed: [] });
      expect(ids(adapter)).toEqual([...Object.keys(there), "old", "old.next"].sort());
      expect(adapter.lines.map(l => l.level)).toEqual(["warn"]);
    }
  });

  it("a new calendar never writes into anything it does not own", async () => {
    const taken: Array<Record<string, unknown>> = [{ cal: folder() }, { cal: state }, { "cal.mine": state }];
    for (const there of taken) {
      const { adapter, known } = await tree(there);
      const { calendars, folders } = run([{ uid: "c2", id: "cal" }]);
      const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
      expect(changes).toEqual({ homes: [{ reason: "occupied" }], removed: [] });
      expect(ids(adapter)).toEqual(Object.keys(there));
    }
  });

  it("behind a calendar that stays the whole chain lives on, a new calendar at one of their ids has no place", async () => {
    const { adapter, known } = await tree({ a: folder("c1"), b: folder("c2"), c: folder("c3") });
    const list = [
      { uid: "c1", id: "BAD ID!" },
      { uid: "c2", id: "a" },
      { uid: "c3", id: "b" },
      { uid: "c4", id: "c" },
    ];
    const { folders } = run(list.slice(1));
    const changes = await reconcileCalendarTree(adapter, known, treeCalendars(list), folders, []);
    expect(changes).toEqual({ homes: [at("b"), at("c"), { reason: "taken" }], removed: [] });
    expect(calendarFolders(known, NS)).toEqual([
      { id: "a", uid: "c1", former: [] },
      { id: "b", uid: "c2", former: [] },
      { id: "c", uid: "c3", former: [] },
    ]);
  });

  it("a new calendar at the folder of another calendar of the list waits for it", async () => {
    const { adapter, known } = await tree({ a: folder("c1") });
    const { calendars, folders } = run([
      { uid: "c1", id: "BAD ID!" },
      { uid: "k2", id: "a" },
    ]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders.slice(1), []);
    expect(changes.homes).toEqual([{ reason: "taken" }]);
  });

  it("the target of an open move is not the folder of its calendar, the one that lives there is", async () => {
    // c1 moves a → b and still lies at a, c2 has not left b; the next time c1 stands aside
    for (const [open, first] of [
      [{ atOldId: true, ids: ["a", "a_moving", "b"] }, at("a")],
      [{ atOldId: false, ids: ["a", "a_moving", "b"] }, { reason: "moving" }],
    ] as const) {
      const { adapter, known } = await tree({ a: folder("c1"), a_moving: folder("c1"), b: folder("c2") });
      const { calendars, folders } = run([
        { uid: "c1", id: "b" },
        { uid: "c2", id: "a" },
      ]);
      const changes = await reconcileCalendarTree(adapter, known, calendars, folders, [open]);
      expect(changes).toEqual({ homes: [first, at("b")], removed: [] });
    }
  });

  it("a move that waits for an open one is named, one that ran or was refused is not named again", async () => {
    const { adapter, known } = await tree({ a: folder("c1"), b: folder("c2") });
    const { calendars, folders } = run([
      { uid: "c1", id: "z" },
      { uid: "c2", id: "a" },
    ]);
    await reconcileCalendarTree(adapter, known, calendars, folders, [{ atOldId: true, ids: ["a", "z"] }]);
    expect(adapter.lines).toEqual([
      {
        level: "warn",
        message: `${NS}.b is not moved to ${NS}.a yet, an unfinished move still holds one of these ids — the next start tries again`,
      },
    ]);
  });

  it("0.20.x ran once more after the update: its channels go into the folder, what stands there stays", async () => {
    const value = (val: string): { val: string; ack: boolean; ts: number; lc: number; q: number } => ({
      val,
      ack: true,
      ts: TS,
      lc: LC,
      q: 0,
    });
    const { adapter, known } = await tree(
      {
        cal: folder("c1"),
        "cal.next": channel,
        "cal.next.date": state,
        next: channel,
        "next.date": state,
        "next.name": state,
      },
      { "cal.next.date": value("kept"), "next.date": value("again"), "next.name": value("added") },
    );
    const { calendars, folders } = run([{ uid: "c1", id: "cal" }]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
    expect(changes).toEqual({ homes: [at("cal")], removed: [] });
    expect(ids(adapter)).toEqual(["cal", "cal.next", "cal.next.date", "cal.next.name"]);
    expect(adapter.states.get(`${NS}.cal.next.date`)?.val).toBe("kept");
    expect(adapter.states.get(`${NS}.cal.next.name`)?.val).toBe("added");
  });

  it("the tree of 0.20.x never goes into what a deleted calendar left at the id, over two starts", async () => {
    const { adapter, known } = await tree({
      bb: folder("c2"),
      "bb.next": channel,
      "bb.next.date": state,
      next: channel,
      "next.date": state,
    });
    const before = structuredClone([...adapter.objects]);
    const { calendars, folders } = run([{ uid: "c1", id: "bb" }]);
    for (let n = 0; n < 2; n++) {
      const { homes } = await reconcileCalendarTree(adapter, known, calendars, folders, []);
      expect(homes).toMatchObject([
        {
          id: "bb",
          elsewhere: new Map(CALENDAR_CHANNELS.map(ch => [ch, undefined as string | undefined])).set("next", "next"),
        },
      ]);
    }
    expect([...adapter.objects]).toEqual(before);
    expect(adapter.lines.map(l => l.message)).toEqual([
      `The datapoints of version 0.20 stay directly below ${NS}, other datapoints already live at ${NS}.bb — remove them there or change the calendar in the adapter settings`,
      `The datapoints of version 0.20 stay directly below ${NS}, other datapoints already live at ${NS}.bb — remove them there or change the calendar in the adapter settings`,
    ]);
  });

  it("an open move of a calendar whose id is the name of a channel is no channel of 0.20.x", async () => {
    const { adapter, known } = await tree({ today: folder("k2"), cal: folder("c1") });
    const { calendars, folders } = run([
      { uid: "c1", id: "cal" },
      { uid: "k2", id: "other" },
    ]);
    const open = [{ atOldId: true, ids: ["today", "other"] }];
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, open);
    expect(changes.homes).toEqual([at("cal"), at("today")]);
  });

  it("while the list is damaged no folder and no channel of 0.20.x goes", async () => {
    const { adapter, known } = await tree({ gone: folder("c9"), today: channel, "de-public": folder("k2") });
    const { calendars, folders } = run([{ uid: "k2", id: "de-public" }]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, [], true);
    expect(changes).toEqual({ homes: [at("de-public")], removed: [] });
    expect(ids(adapter)).toEqual(["de-public", "gone", "today"]);
  });

  it("two calendars with one uid own no folder, each stays at its id", async () => {
    const { adapter, known } = await tree({ a: folder("c1") });
    const { calendars, folders } = run([
      { uid: "c1", id: "a" },
      { uid: "c1", id: "b" },
    ]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
    expect(changes.homes).toEqual([at("a"), at("b")]);
    const again = run([
      { uid: "c1", id: "b" },
      { uid: "c1", id: "a" },
    ]);
    const swapped = await reconcileCalendarTree(adapter, known, again.calendars, again.folders, []);
    expect(swapped.homes).toEqual([at("b"), at("a")]);
  });

  it("a channel of 0.20.x whose place is taken stays and is published there, the others move", async () => {
    const { adapter, known } = await tree({
      today: channel,
      next: channel,
      "next.date": state,
      cal: folder("c1"),
      "cal.today": folder(),
    });
    const { calendars, folders } = run([{ uid: "c1", id: "cal" }]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
    expect(changes).toEqual({ homes: [{ id: "cal", elsewhere: new Map([["today", "today"]]) }], removed: [] });
    expect(ids(adapter)).toEqual(["cal", "cal.next", "cal.next.date", "cal.today", "today"]);
  });

  it("the tree of 0.20.x stays as a whole when something else holds the first calendar's id", async () => {
    const { adapter, known } = await tree({ cal: folder(), today: channel, next: channel });
    const { calendars, folders } = run([{ uid: "c1", id: "cal" }]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, []);
    const elsewhere = new Map([
      ["today", "today"],
      ["yesterday", undefined],
      ["tomorrow", undefined],
      ["dayAfterTomorrow", undefined],
      ["next", "next"],
    ]);
    expect(changes).toEqual({ homes: [{ id: "cal", elsewhere }], removed: [] });
    expect(ids(adapter)).toEqual(["cal", "next", "today"]);
  });

  it("an open move: the calendar goes on at the old id, or waits while it is on its way", async () => {
    for (const atOldId of [true, false]) {
      const { adapter, known } = await tree({ old: folder("c1"), cal: folder("c1"), "cal.next": channel });
      const open = [{ atOldId, ids: ["old", "cal"] }];
      const { calendars, folders } = run([
        { uid: "c1", id: "cal" },
        { uid: "c2", id: "old" },
      ]);
      const changes = await reconcileCalendarTree(adapter, known, calendars, folders, open);
      expect(changes).toEqual({
        homes: [atOldId ? at("old") : { reason: "moving" }, { reason: "held" }],
        removed: [],
      });
      expect(ids(adapter)).toEqual(["cal", "cal.next", "old"]);
    }
  });

  it("nothing moves to an id of an open move, and a deleted calendar's folder there stays", async () => {
    const { adapter, known } = await tree({ old: folder("c1"), other: folder("c2"), today: channel });
    const open = [
      { atOldId: true, ids: ["old", "cal"] },
      { atOldId: true, ids: ["today", "gone.today"] },
    ];
    const { calendars, folders } = run([{ uid: "c2", id: "cal" }]);
    const changes = await reconcileCalendarTree(adapter, known, calendars, folders, open);
    expect(changes).toEqual({ homes: [at("other")], removed: [] });
    expect(ids(adapter)).toEqual(["old", "other", "today"]);
  });

  it("an open move of a channel of 0.20.x: the channel goes on at its old id or waits, the others move", async () => {
    for (const atOldId of [true, false]) {
      const { adapter, known } = await tree({ cal: folder("c1"), today: channel, next: channel });
      const open = [{ atOldId, ids: ["today", "cal.today"] }];
      const { calendars, folders } = run([{ uid: "c1", id: "cal" }]);
      const changes = await reconcileCalendarTree(adapter, known, calendars, folders, open);
      const elsewhere = new Map([["today", atOldId ? "today" : undefined]]);
      expect(changes).toEqual({ homes: [{ id: "cal", elsewhere }], removed: [] });
      expect(ids(adapter)).toEqual(["cal", "cal.next", "today"]);
    }
  });
});
