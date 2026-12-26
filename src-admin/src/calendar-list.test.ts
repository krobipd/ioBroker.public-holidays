import { describe, expect, it, vi } from "vitest";
import Holidays from "date-holidays";

import { listDamage, planFolders, treeCalendars } from "../../src/lib/holiday-shared.js";
import {
  addCalendar,
  copyCalendar,
  displayName,
  idProblem,
  moveCalendar,
  type NamingContext,
  nextUid,
  patchCalendar,
  rebuildCalendarId,
  removeCalendar,
  repairUids,
  setCalendarId,
  setCalendarName,
  treeChanges,
} from "./calendar-list";

const hd = new Holidays();
const ctx: NamingContext = {
  systemCountry: "DE",
  language: "en",
  source: hd,
  supported: new Set(Object.keys(hd.getCountries())),
};

const auto = (extra: Record<string, unknown>): Record<string, unknown> => ({
  uid: "c1",
  name: "",
  nameAuto: true,
  id: "",
  country: "",
  state: "",
  region: "",
  typePublic: true,
  ...extra,
});

describe("automatic name and id", () => {
  it("the id follows location and types, the name follows while automatic", () => {
    const [cal] = patchCalendar(
      [auto({ id: "system-public" })],
      0,
      { country: "AT", typePublic: false, typeBank: true },
      [],
      ctx,
    );
    expect(cal).toMatchObject({ id: "at-bank", name: "Austria", nameAuto: true });
  });

  it("the id takes the next free number when another calendar holds the standard id", () => {
    const list = [auto({ uid: "c1", id: "at-bank" }), auto({ uid: "c2", id: "system-public" })];
    expect(patchCalendar(list, 1, { country: "AT", typePublic: false, typeBank: true }, [], ctx)[1].id).toBe(
      "at-bank-2",
    );
  });

  it("a name the user gave stays, the id still follows the location", () => {
    const [cal] = patchCalendar([auto({ name: "Mine", nameAuto: false, id: "mine" })], 0, { country: "AT" }, [], ctx);
    expect(cal).toMatchObject({ name: "Mine", id: "at-public" });
  });

  it("bridge days, excludes and the name never move the folder — a -2 stays when its twin is gone", () => {
    const list = [auto({ uid: "c2", id: "de-by-public-2", country: "DE", state: "BY" })];
    expect(patchCalendar(list, 0, { includeBridgeDays: true }, list, ctx)[0].id).toBe("de-by-public-2");
    expect(patchCalendar(list, 0, { excludeHolidays: ["x"] }, list, ctx)[0].id).toBe("de-by-public-2");
    expect(setCalendarName(list, 0, "Heinz")[0].id).toBe("de-by-public-2");
    expect(setCalendarName(list, 0, "")[0]).toMatchObject({ name: "", id: "de-by-public-2" });
  });

  it("an edit undone gives the saved id back and moves nothing", () => {
    const saved = [auto({ uid: "c2", id: "de-by-public-2", country: "DE", state: "BY" })];
    const changed = patchCalendar(saved, 0, { typeBank: true }, saved, ctx);
    expect(changed[0].id).toBe("de-by-public-bank");
    const undone = patchCalendar(changed, 0, { typeBank: false }, saved, ctx);
    expect(undone[0].id).toBe("de-by-public-2");
    expect(treeChanges(saved, undone)).toEqual({ moves: [], removals: [] });
  });

  it("a stored name is the display name, an empty one the standard name — the location only", () => {
    expect(displayName(auto({ name: "Mine" }), ctx)).toBe("Mine");
    expect(displayName(auto({ country: "DE", state: "BY", includeBridgeDays: true }), ctx)).toBe("Germany · Bayern");
  });
});

describe("an id another calendar holds, held when saved or held before is taken", () => {
  const de = (uid: string, state: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
    auto({ uid, id: `de-${state.toLowerCase()}-public`, name: uid, nameAuto: false, country: "DE", state, ...extra });
  const to = (
    list: Record<string, unknown>[],
    index: number,
    state: string,
    saved: Record<string, unknown>[],
  ): Record<string, unknown>[] => patchCalendar(list, index, { country: "DE", state }, saved, ctx);
  const ids = (list: Record<string, unknown>[]): unknown[] => list.map(c => c.id);
  const savedBy = [de("c1", "BY")];

  it("a new calendar in the same edit, and one after saving", () => {
    const moved = to(savedBy, 0, "NW", savedBy);
    expect(moved[0]).toEqual({ ...de("c1", "NW"), formerIds: ["de-by-public"] });
    for (const saved of [savedBy, moved]) {
      const added = to(addCalendar(moved, saved, ctx), 1, "BY", saved);
      expect(ids(added)).toEqual(["de-nw-public", "de-by-public-2"]);
      expect(added[1]).not.toHaveProperty("formerIds");
    }
  });

  it("a new calendar that starts at such an id takes the next number at once", () => {
    const saved = [auto({ uid: "c1", id: "system-public" })];
    const moved = to(saved, 0, "BY", saved);
    expect(addCalendar(moved, saved, ctx)[1].id).toBe("system-public-2");
    expect(addCalendar(moved, moved, ctx)[1].id).toBe("system-public-2");
  });

  it("a copy takes neither the id nor the note", () => {
    const moved = to(savedBy, 0, "NW", savedBy);
    const back = to(moved, 0, "BY", moved);
    const copied = copyCalendar(back, 0, moved, "copy", ctx);
    expect(ids(copied)).toEqual(["de-by-public", "de-by-public-2"]);
    expect(copied[0].formerIds).toEqual(["de-by-public", "de-nw-public"].filter(id => id !== copied[0].id));
    expect(copied[1]).not.toHaveProperty("formerIds");
    // the copy moved to where its source has been
    expect(to(copied, 1, "NW", moved)[1].id).toBe("de-nw-public-2");
  });

  it("two calendars that swap their location keep apart", () => {
    const saved = [de("c1", "BY"), de("c2", "NW")];
    const swapped = to(to(saved, 0, "NW", saved), 1, "BY", saved);
    expect(ids(swapped)).toEqual(["de-nw-public-2", "de-by-public-2"]);
    expect(to(to(swapped, 0, "BY", saved), 1, "NW", saved)).toEqual(saved);
  });

  it("the button that builds a new id keeps to it, too", () => {
    const saved = [de("c1", "NW", { formerIds: ["de-by-public"] }), de("c2", "BY", { id: "a-" })];
    const rebuilt = rebuildCalendarId(saved, 1, saved, ctx);
    expect(rebuilt[1]).toEqual({ ...saved[1], id: "de-by-public-2" });
  });

  it("a calendar goes back to an id it had before", () => {
    const saved = [de("c1", "HE", { formerIds: ["de-by-public", "de-nw-public"] }), de("c2", "BE")];
    const back = to(saved, 0, "BY", saved);
    expect(back[0]).toMatchObject({ id: "de-by-public", formerIds: ["de-nw-public", "de-he-public"] });
  });

  it("only what was saved is noted, and an edit undone leaves the entry as it was saved", () => {
    for (const note of [{}, { formerIds: ["de-nw-public"] }, { formerIds: "damaged" }]) {
      const saved = [auto({ uid: "c1", id: "de-by-public", country: "DE", state: "BY", ...note })];
      const through = to(to(saved, 0, "HE", saved), 0, "BE", saved);
      const before = Array.isArray(note.formerIds) ? note.formerIds : [];
      expect(through[0].formerIds).toEqual([...before, "de-by-public"]);
      expect(JSON.stringify(to(through, 0, "BY", saved))).toBe(JSON.stringify(saved));
    }
  });

  it("its ids are free again once the calendar is deleted", () => {
    const saved = [de("c1", "NW", { formerIds: ["de-by-public"] }), de("c2", "HE")];
    const left = removeCalendar(saved, 0);
    expect(to(left, 0, "BY", saved)[0].id).toBe("de-by-public");
    expect(to(left, 0, "NW", saved)[0].id).toBe("de-nw-public");
  });

  it("a damaged note counts as none; an id held twice by hand is no former id of the one that never had it", () => {
    for (const formerIds of ["de-by-public", { 0: "de-by-public" }, [1, null, "NO ID"]]) {
      const saved = [de("c1", "NW", { formerIds }), de("c2", "HE")];
      expect(to(saved, 1, "BY", saved)[1].id).toBe("de-by-public");
    }
    const twice = [de("c1", "BY"), de("c2", "BY")];
    expect(rebuildCalendarId(twice, 1, twice, ctx)[1]).toEqual({ ...twice[1], id: "de-by-public-2" });
    // an edit undone does not bring back an id the other one holds
    expect(to(to(twice, 1, "HE", twice), 1, "BY", twice)[1].id).toBe("de-by-public-2");
  });

  it("the page saves a list in which a calendar already holds an earlier id of another one", () => {
    const saved = [de("c1", "NW", { formerIds: ["de-by-public"] }), de("c2", "BY")];
    expect(idProblem(saved, 1)).toBeNull();
    // and that calendar comes back to it when an edit is undone
    expect(to(to(saved, 1, "HE", saved), 1, "BY", saved)).toEqual(saved);
  });
});

describe("a folder name the user typed", () => {
  const saved = [auto({ uid: "c2", id: "de-by-public-2", country: "DE", state: "BY" })];
  const own = setCalendarId(saved, 0, "Oma Erna", saved, ctx);

  it("is made into an id, marked as the user's and notes the id before", () => {
    expect(own).toEqual([{ ...saved[0], id: "oma-erna", idAuto: false, formerIds: ["de-by-public-2"] }]);
    expect(treeChanges(saved, own).moves).toEqual([{ uid: "c2", from: "de-by-public-2", to: "oma-erna" }]);
  });

  it.each([
    ["country", { country: "AT", state: "", region: "" }],
    ["state", { state: "BE" }],
    ["region", { region: "A" }],
    ["type", { typeBank: true }],
  ])("stays when the %s changes, before and after saving", (_what, patch) => {
    expect(patchCalendar(own, 0, patch, saved, ctx)[0]).toMatchObject({ id: "oma-erna", idAuto: false });
    expect(patchCalendar(own, 0, patch, own, ctx)[0]).toMatchObject({ id: "oma-erna", idAuto: false });
  });

  it("emptied before saving, the entry is again as it was saved", () => {
    expect(setCalendarId(own, 0, "", saved, ctx)).toEqual(saved);
  });

  it("emptied after saving, the adapter builds it — never the saved one, which was the user's", () => {
    const emptied = setCalendarId(own, 0, " - ", own, ctx);
    // the calendar goes back to the standard id; the number is only for a taken one
    expect(emptied).toEqual([{ ...saved[0], id: "de-by-public", formerIds: ["de-by-public-2", "oma-erna"] }]);
    const elsewhere = patchCalendar(emptied, 0, { state: "BE" }, own, ctx);
    expect(elsewhere[0].id).toBe("de-be-public");
    expect(patchCalendar(elsewhere, 0, { state: "BY" }, own, ctx)[0].id).toBe("de-by-public");
  });

  it("emptied on another location, the id is the one of that location", () => {
    const moved = patchCalendar(own, 0, { state: "BE" }, saved, ctx);
    expect(setCalendarId(moved, 0, "", saved, ctx)[0].id).toBe("de-be-public");
  });

  it("the automatic name typed is the user's all the same", () => {
    const typed = setCalendarId(saved, 0, "de-by-public-2", saved, ctx);
    expect(typed).toEqual([{ ...saved[0], idAuto: false }]);
    expect(patchCalendar(typed, 0, { state: "BE" }, saved, ctx)[0].id).toBe("de-by-public-2");
  });

  it("gets a number when another calendar holds it or held it before", () => {
    const list = [auto({ uid: "c1", id: "oma", formerIds: ["opa"] }), auto({ uid: "c2", id: "x" })];
    expect(setCalendarId(list, 1, "Oma", list, ctx)[1].id).toBe("oma-2");
    expect(setCalendarId(list, 1, "opa", list, ctx)[1].id).toBe("opa-2");
    expect(setCalendarId(list, 0, "opa", list, ctx)[0].id).toBe("opa");
  });

  it("another calendar's automatic id gives way to it", () => {
    const list = [setCalendarId(saved, 0, "at-public", saved, ctx)[0], auto({ uid: "c1", id: "system-public" })];
    expect(patchCalendar(list, 1, { country: "AT" }, list, ctx)[1].id).toBe("at-public-2");
  });

  it.each(["today", "yesterday", "Tomorrow", "next"])("%s, a channel of the old tree, gets a number", name => {
    expect(setCalendarId(saved, 0, name, saved, ctx)[0].id).toBe(`${name.toLowerCase()}-2`);
  });

  it("a copy starts with the automatic one and follows its settings", () => {
    const copied = copyCalendar(own, 0, own, "copy", ctx);
    expect(copied[1]).not.toHaveProperty("idAuto");
    expect(copied.map(c => c.id)).toEqual(["oma-erna", "de-by-public"]);
    expect(patchCalendar(copied, 1, { state: "BE" }, own, ctx)[1].id).toBe("de-be-public");
  });

  it("the button builds an automatic one", () => {
    const broken = [auto({ id: "a-", idAuto: false, country: "DE", state: "BY" })];
    const [rebuilt] = rebuildCalendarId(broken, 0, broken, ctx);
    expect(rebuilt).toEqual(auto({ id: "de-by-public", country: "DE", state: "BY" }));
  });
});

describe("the typed name and an id that cannot be saved", () => {
  it("a typed name is the user's from then on", () => {
    expect(setCalendarName([auto({})], 0, "Heinz")[0]).toMatchObject({ name: "Heinz", nameAuto: false });
  });

  it("an empty, invalid or twice held id cannot be saved", () => {
    expect(idProblem([auto({ id: "" })], 0)).toBe("missing");
    expect(idProblem([auto({ id: "a-" })], 0)).toBe("missing");
    expect(idProblem([auto({ id: "a" }), auto({ uid: "c2", id: "a" })], 1)).toBe("taken");
    expect(idProblem([auto({ id: "a" }), auto({ uid: "c2", id: "b" })], 1)).toBeNull();
  });

  it("the button builds the standard id, with the next free number when it is held", () => {
    expect(rebuildCalendarId([auto({ id: "", country: "DE", state: "BY" })], 0, [], ctx)[0].id).toBe("de-by-public");
    const twice = [
      auto({ uid: "c1", id: "de-by-public", country: "DE", state: "BY" }),
      auto({ uid: "c2", id: "de-by-public", country: "DE", state: "BY" }),
    ];
    expect(rebuildCalendarId(twice, 1, [], ctx).map(c => c.id)).toEqual(["de-by-public", "de-by-public-2"]);
  });

  it("an id that cannot be saved changes only by the button or a new location — bridge days leave it", () => {
    const list = [auto({ id: "", country: "DE", state: "BY" })];
    expect(patchCalendar(list, 0, { includeBridgeDays: true }, list, ctx)[0].id).toBe("");
    expect(patchCalendar([auto({ id: "a-", country: "DE" })], 0, { excludeHolidays: ["x"] }, [], ctx)[0].id).toBe("a-");
    expect(patchCalendar(list, 0, { state: "BE" }, list, ctx)[0].id).toBe("de-be-public");
  });
});

describe("list operations", () => {
  const list = [auto({ uid: "c1", id: "one", name: "One" }), auto({ uid: "c2", id: "two", name: "Two" })];

  it("a uid is given once: never again after its calendar is gone, and c1 is never given", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 });
    const random = vi.spyOn(Math, "random").mockReturnValueOnce(0.5);
    try {
      const first = nextUid([], []);
      // the same moment and the same random number once more: the list or the saved list still holds it
      random.mockReturnValueOnce(0.5).mockReturnValueOnce(0.25);
      const second = nextUid([auto({ uid: first })], []);
      random.mockReturnValueOnce(0.5).mockReturnValueOnce(0.75);
      const third = nextUid([], [auto({ uid: first })]);
      random.mockReturnValueOnce(0.5);
      vi.setSystemTime(1_800_000_000_001);
      // nothing holds it any more, only a folder in the tree may — the time has gone on
      const later = nextUid([], []);
      expect(new Set([first, second, third, later, "c1"]).size).toBe(5);
    } finally {
      random.mockRestore();
      vi.useRealTimers();
    }
  });

  it("a new calendar starts as the single-calendar card did, with standard name and id", () => {
    const next = addCalendar(list, [], ctx);
    expect(next).toHaveLength(3);
    expect(["c1", "c2", undefined]).not.toContain(next[2].uid);
    expect(next[2]).toMatchObject({
      country: "",
      typePublic: true,
      id: "system-public",
      name: "System country",
      nameAuto: true,
    });
  });

  it("a copy sits below its source with every setting, its own uid, name and the standard id", () => {
    const next = copyCalendar(list, 0, [], "One (copy)", ctx);
    expect(next.map(c => c.id)).toEqual(["one", "system-public", "two"]);
    expect(["c1", "c2", undefined]).not.toContain(next[1].uid);
    expect(next[1]).toMatchObject({ name: "One (copy)", nameAuto: false, typePublic: true });
  });

  it("a copy of a -2 takes the next free number of the standard id, never -2-2", () => {
    const twins = [
      auto({ uid: "c1", id: "de-by-public", country: "DE", state: "BY" }),
      auto({ uid: "c2", id: "de-by-public-2", country: "DE", state: "BY" }),
    ];
    expect(copyCalendar(twins, 1, [], "x", ctx).map(c => c.id)).toEqual([
      "de-by-public",
      "de-by-public-2",
      "de-by-public-3",
    ]);
  });

  it("remove and move change only the list", () => {
    expect(removeCalendar(list, 0).map(c => c.uid)).toEqual(["c2"]);
    expect(moveCalendar(list, 1, -1).map(c => c.uid)).toEqual(["c2", "c1"]);
    expect(moveCalendar(list, 0, -1).map(c => c.uid)).toEqual(["c1", "c2"]);
    expect(moveCalendar(list, 1, 1).map(c => c.uid)).toEqual(["c1", "c2"]);
  });

  it("no operation changes the list it was given", () => {
    const before = JSON.stringify(list);
    patchCalendar(list, 0, { country: "AT" }, list, ctx);
    copyCalendar(list, 0, [], "x", ctx);
    removeCalendar(list, 0);
    moveCalendar(list, 0, 1);
    rebuildCalendarId(list, 0, [], ctx);
    setCalendarName(list, 0, "x");
    setCalendarId(list, 0, "x", [], ctx);
    expect(JSON.stringify(list)).toBe(before);
  });
});

describe("treeChanges — what saving changes in the object tree", () => {
  const saved = [auto({ uid: "c1", id: "one", name: "One" }), auto({ uid: "c2", id: "two", name: "Two" })];

  it("a calendar with a new id moves its folder", () => {
    const edited = [auto({ uid: "c1", id: "uno" }), saved[1]];
    expect(treeChanges(saved, edited)).toEqual({ moves: [{ uid: "c1", from: "one", to: "uno" }], removals: [] });
  });

  it("a deleted calendar takes its folder with it", () => {
    expect(treeChanges(saved, [saved[0]])).toEqual({ moves: [], removals: [{ id: "two", name: "Two" }] });
  });

  it("a folder whose id another calendar keeps stays — as the run decides it", () => {
    // c2 deleted, a new calendar takes the id "two": the run reuses the folder, nothing goes
    expect(treeChanges(saved, [saved[0], auto({ uid: "c3", id: "two" })])).toEqual({ moves: [], removals: [] });
  });

  it("a folder that came from another id goes, unless the new calendar at its id was there, too", () => {
    const moved = [{ ...auto({ uid: "c1", id: "fr", name: "One" }), formerIds: ["de"] }];
    const added = auto({ uid: "c3", id: "fr" });
    expect(treeChanges(moved, [added])).toEqual({ moves: [], removals: [{ id: "fr", name: "One" }] });
    expect(treeChanges(moved, [{ ...added, formerIds: ["de"] }]).removals).toEqual([]);
  });

  it("a folder that may share its recording with a calendar that stays is not listed as going", () => {
    const list = [{ ...auto({ uid: "c1", id: "fr" }), formerIds: ["de"] }, auto({ uid: "c2", id: "de" })];
    expect(treeChanges(list, [list[1]])).toEqual({ moves: [], removals: [] });
  });

  it("a folder follows its calendar, never the id: a chain lists both moves", () => {
    // c1 takes the id c2 held so far, c2 has a new one — each folder goes with its own calendar
    const edited = [auto({ uid: "c1", id: "two" }), auto({ uid: "c2", id: "three" })];
    expect(treeChanges(saved, edited)).toEqual({
      moves: [
        { uid: "c1", from: "one", to: "two" },
        { uid: "c2", from: "two", to: "three" },
      ],
      removals: [],
    });
  });

  it("two calendars that swapped their ids swap their folders", () => {
    const edited = [auto({ uid: "c1", id: "two" }), auto({ uid: "c2", id: "one" })];
    expect(treeChanges(saved, edited).moves).toEqual([
      { uid: "c1", from: "one", to: "two" },
      { uid: "c2", from: "two", to: "one" },
    ]);
  });

  it("the folder of a deleted calendar goes when the calendar taking its id brings its own", () => {
    expect(treeChanges(saved, [auto({ uid: "c1", id: "two" })])).toEqual({
      moves: [{ uid: "c1", from: "one", to: "two" }],
      removals: [{ id: "two", name: "Two" }],
    });
  });

  it("an id that cannot be saved moves nothing yet", () => {
    expect(treeChanges(saved, [auto({ uid: "c1", id: "" }), saved[1]]).moves).toEqual([]);
  });

  it("nothing changed, nothing listed", () => {
    expect(treeChanges(saved, saved)).toEqual({ moves: [], removals: [] });
  });
});

describe("repairUids — a list edited by hand", () => {
  const folders = [
    { id: "one", uid: "c1", former: [] },
    { id: "two", uid: "c2", former: [] },
  ];

  it.each([
    ["a missing uid", [auto({ uid: undefined, id: "one" }), auto({ uid: "c2", id: "two" })], ["c2"]],
    ["an empty uid", [auto({ uid: "", id: "one" }), auto({ uid: "c2", id: "two" })], ["c2"]],
    ["one uid twice", [auto({ uid: "c1", id: "one" }), auto({ uid: "c1", id: "two" })], []],
    ["one uid twice, the other way round", [auto({ uid: "c1", id: "two" }), auto({ uid: "c1", id: "one" })], []],
  ])("%s: a new one, every healthy uid stays, and saving takes no folder at an id of the list", (_name, list, kept) => {
    const repaired = repairUids(list);
    expect(listDamage({ calendars: repaired })).toEqual([]);
    expect(repaired.map(c => c.uid).filter(uid => uid === "c1" || uid === "c2")).toEqual(kept);
    expect(repaired.map(c => c.id)).toEqual(list.map(c => c.id));
    expect(planFolders(folders, treeCalendars(repaired))).toEqual({ moves: [], removals: [] });
    expect(treeChanges(list, repaired)).toEqual({ moves: [], removals: [] });
  });
});
