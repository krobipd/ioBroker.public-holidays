import { moveDatapoints, type DatapointMoveAdapter, type ResumedMove } from "./datapoint-move";
import { errText } from "./err-text";
import { FIRST_CALENDAR_UID, planFolders, type TreeCalendar, type TreeFolder } from "./holiday-shared";
import type { KnownObjects } from "./known-objects";
import {
  CALENDAR_CHANNELS,
  ensureCalendarFolder,
  type CalendarFolder,
  type ElsewhereChannels,
} from "./state-publisher";

/*
 * The calendar folders follow the settings (design decisions 20 and 22), by the rule the card's red
 * box shows too (`planFolders` in holiday-shared.ts):
 *
 * - the folder of a deleted calendar goes, with everything below it, through the fleet removal — the
 *   user's deletion options decide about a recorded datapoint (object-removal.ts);
 * - a folder whose calendar got a new id moves there, and the tree of 0.20.x — five channels directly
 *   below the instance — moves into the folder of the first calendar (the one the settings of 0.20.x
 *   became). Every move goes through the fleet's move master (datapoint-move.ts), which carries values,
 *   recordings, rooms, functions and aliases, swaps ids, never writes over another object, writes the
 *   line of each move and finishes an interrupted one on the next start.
 *
 * Where a calendar is published is read from the tree after the moves ({@link CalendarHome}): a folder
 * whose move was blocked lives on under its old id, and nothing is written into an object that is not
 * the calendar's own.
 */

/** A move an earlier start left unfinished and this one could not complete, with ids below the instance. */
export interface OpenPlace {
  /** Whether the datapoints still live under `ids[0]`; otherwise nothing is written for them in this run. */
  atOldId: boolean;
  /** Every id they can stand under: nothing is made, moved or deleted there. */
  ids: readonly string[];
}

/** Where a calendar lives after the pass. */
export interface CalendarPlace {
  /** The id of its folder. */
  id: string;
  /** Its channels that do not live below that folder. */
  elsewhere: ElsewhereChannels;
}

/** Why a calendar has no place to be published in this run. */
export interface NoPlace {
  /** `occupied`: something else lives at its id; `moving`: a move of its datapoints is still open. */
  reason: "occupied" | "moving";
}

/** What became of a calendar's datapoints. */
export type CalendarHome = CalendarPlace | NoPlace;

/** What a pass did — a removal makes the run wait for the removal's report line. */
export interface TreeChanges {
  /** Where each published calendar lives, in the order of the folders handed in. */
  homes: CalendarHome[];
  /** Folders and channels of 0.20.x removed with their calendar. */
  removed: string[];
}

/** The minimum of an object the pass reads. */
interface StoredObject {
  type?: unknown;
  native?: { uid?: unknown };
}

/**
 * The moves that are still open after `resumeMoves`, with ids below the instance.
 *
 * @param namespace the instance namespace
 * @param resumed what `resumeMoves` returned
 * @returns the open moves
 */
export function openMoves(namespace: string, resumed: ReadonlyMap<string, ResumedMove>): OpenPlace[] {
  return [...resumed.values()].flatMap(move =>
    move.open ? [{ atOldId: move.atOldId, ids: move.ids.map(id => id.slice(namespace.length + 1)) }] : [],
  );
}

/**
 * Whether an id is part of an open move: one of its ids, an id below one, or one above it.
 *
 * @param open the open moves
 * @param id the id below the instance
 * @returns true when nothing may be made, moved or deleted there
 */
export function touchesOpen(open: readonly OpenPlace[], id: string): boolean {
  return open.some(move =>
    move.ids.some(other => id === other || id.startsWith(`${other}.`) || other.startsWith(`${id}.`)),
  );
}

/**
 * The calendar folders in the tree: the folders directly below the instance that carry a calendar
 * uid in `native` (a folder the user made himself carries none and is never touched).
 *
 * @param known the own object tree, loaded
 * @param namespace the instance namespace
 * @returns id and uid of each calendar folder
 */
export function calendarFolders(known: KnownObjects, namespace: string): TreeFolder[] {
  const folders: TreeFolder[] = [];
  for (const full of known.ids()) {
    const id = full.slice(namespace.length + 1);
    const obj = known.get(full) as StoredObject | undefined;
    if (!id.includes(".") && obj?.type === "folder" && obj.native && "uid" in obj.native) {
      folders.push({ id, uid: typeof obj.native.uid === "string" ? obj.native.uid : "" });
    }
  }
  return folders;
}

/** The delete a move is handed (`remove` of `moveDatapoints` and `resumeMoves`): the old ids, the deepest first. */
export type MoveDelete = (ids: readonly string[]) => Promise<void>;

/**
 * The delete of a move: each old id goes through the store's `deleteMoved`, so the store never holds an
 * id a move took away. Only a move calls it — handed straight into `moveDatapoints(` or `resumeMoves(`.
 *
 * @param known the own object tree
 * @returns the delete
 */
export function movedAway(known: KnownObjects): MoveDelete {
  return async ids => {
    for (const id of ids) {
      await known.deleteMoved(id);
    }
  };
}

/**
 * The channels of the tree of 0.20.x that are still there: the five channel names of a calendar
 * folder, directly below the instance, as channels.
 *
 * @param known the own object tree, loaded
 * @param namespace the instance namespace
 * @returns the channel ids below the instance
 */
export function legacyChannels(known: KnownObjects, namespace: string): string[] {
  return CALENDAR_CHANNELS.filter(
    ch => (known.get(`${namespace}.${ch}`) as StoredObject | undefined)?.type === "channel",
  );
}

/**
 * Where a calendar's folder is after the folder moves: its own folder wherever it stands, the folder a
 * deleted calendar left at its id, or its id while nothing lives there.
 *
 * @param known the own object tree
 * @param namespace the instance namespace
 * @param calendar id and uid of the calendar
 * @param others the uids of the other calendars of the list
 * @param open the open moves
 * @returns the folder id, or why there is none
 */
function folderHome(
  known: KnownObjects,
  namespace: string,
  calendar: Pick<CalendarFolder, "id" | "uid">,
  others: ReadonlySet<string>,
  open: readonly OpenPlace[],
): string | NoPlace {
  const { id, uid } = calendar;
  const folders = calendarFolders(known, namespace);
  const own = folders.filter(f => uid !== "" && f.uid === uid && !others.has(uid));
  const moving = open.find(move => own.some(f => move.ids.includes(f.id)));
  if (moving) {
    return moving.atOldId ? moving.ids[0] : { reason: "moving" };
  }
  const mine = own.find(f => f.id === id) ?? own[0];
  if (mine) {
    return mine.id;
  }
  if (touchesOpen(open, id)) {
    return { reason: "moving" };
  }
  const there = folders.find(f => f.id === id);
  const free = there ? !others.has(there.uid) : !known.get(id) && known.ids(id).length === 0;
  return free ? id : { reason: "occupied" };
}

/**
 * Bring the tree in line with the calendar list before the run publishes: the folders of deleted
 * calendars go, the folders of calendars with a new id move, and the tree of 0.20.x moves into the
 * folder of the first calendar — or goes, when that calendar was deleted; a calendar whose id cannot
 * be published leaves its folder untouched. Nothing is touched that belongs to an open move.
 *
 * @param adapter the adapter (object and state I/O, log)
 * @param known the own object tree, loaded; it follows every move
 * @param calendars every calendar of the list ({@link treeCalendars})
 * @param folders the folders of the calendars the run publishes
 * @param open the moves that are still open ({@link openMoves})
 * @returns where each of these calendars lives and what was removed
 */
export async function reconcileCalendarTree(
  adapter: DatapointMoveAdapter,
  known: KnownObjects,
  calendars: readonly TreeCalendar[],
  folders: readonly CalendarFolder[],
  open: readonly OpenPlace[],
): Promise<TreeChanges> {
  const ns = adapter.namespace;
  const removed: string[] = [];
  const settled = calendarFolders(known, ns).filter(f => !touchesOpen(open, f.id));
  const plan = planFolders(settled, calendars);
  for (const id of plan.removals) {
    await known.remove(id, { recursive: true });
    removed.push(id);
  }
  // one list, so the master sees a swap and a chain as a whole
  const moves = plan.moves
    .filter(m => !touchesOpen(open, m.to))
    .map(m => ({ from: `${ns}.${m.from}`, to: `${ns}.${m.to}` }));
  await moveDatapoints(adapter, moves, errText, {
    remove: movedAway(known),
    write: (id, obj) => known.replace(id, obj),
  });

  const homes: CalendarHome[] = [];
  for (const folder of folders) {
    // of two calendars with one uid (a hand-edited list) the first one owns the folder
    const self = calendars.findIndex(c => c.usable && c.id === folder.id);
    const owner = calendars.findIndex(c => c.uid === folder.uid);
    const others = new Set(
      calendars
        .filter((c, i) => c.uid !== "" && (c.uid !== folder.uid || owner !== self) && i !== self)
        .map(c => c.uid),
    );
    const home = folderHome(known, ns, folder, others, open);
    if (folder.uid === FIRST_CALENDAR_UID && owner === self) {
      homes.push(await legacyHome(adapter, known, folder, home, open));
    } else {
      homes.push(typeof home === "string" ? { id: home, elsewhere: new Map() } : home);
    }
  }

  if (!calendars.some(c => c.uid === FIRST_CALENDAR_UID)) {
    for (const ch of legacyChannels(known, ns).filter(id => !touchesOpen(open, id))) {
      await known.remove(ch, { recursive: true });
      removed.push(ch);
    }
  }
  return { homes, removed };
}

/**
 * Where the first calendar lives: the tree of 0.20.x moves into its folder. A channel that cannot move
 * stays where it is and is published there, all five when something else lives at the calendar's id.
 *
 * @param adapter the adapter (object and state I/O, log)
 * @param known the own object tree; it follows every move
 * @param folder the folder of the first calendar
 * @param home where that folder is, or why there is none
 * @param open the moves that are still open
 * @returns where the calendar lives
 */
async function legacyHome(
  adapter: DatapointMoveAdapter,
  known: KnownObjects,
  folder: CalendarFolder,
  home: string | NoPlace,
  open: readonly OpenPlace[],
): Promise<CalendarHome> {
  const ns = adapter.namespace;
  const legacy = legacyChannels(known, ns);
  const elsewhere = new Map<string, string | undefined>();
  let id = folder.id;
  if (typeof home === "string") {
    id = home;
    const free = legacy.filter(ch => !touchesOpen(open, ch));
    if (free.length > 0) {
      await ensureCalendarFolder(known, { ...folder, id });
      const moves = free.map(ch => ({ from: `${ns}.${ch}`, to: `${ns}.${id}.${ch}` }));
      const results = await moveDatapoints(adapter, moves, errText, {
        remove: movedAway(known),
        write: (to, obj) => known.replace(to, obj),
      });
      for (const ch of free.filter(c => results.get(`${ns}.${c}`)?.blocked)) {
        elsewhere.set(ch, ch);
      }
    }
  } else if (home.reason === "moving" || legacy.length === 0) {
    return home;
  } else {
    for (const ch of CALENDAR_CHANNELS) {
      elsewhere.set(ch, legacy.includes(ch) ? ch : undefined);
    }
  }
  for (const { atOldId, ids } of open.filter(m => CALENDAR_CHANNELS.includes(m.ids[0]))) {
    elsewhere.set(ids[0], atOldId ? ids[0] : undefined);
  }
  return { id, elsewhere };
}
