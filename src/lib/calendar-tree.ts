import { moveDatapoints, type DatapointMoveAdapter, type ResumedMove } from "./datapoint-move";
import { errText } from "./err-text";
import {
  FIRST_CALENDAR_UID,
  FORMER_IDS_KEY,
  formerIds,
  mayTakeOver,
  planFolders,
  sharesRecording,
  type TreeCalendar,
  type TreeFolder,
} from "./holiday-shared";
import type { KnownObjects } from "./known-objects";
import { legacyStaysText, postponedMoveText, sharedRecordingText } from "./run-messages";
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
  /** Whether the datapoints still live under `ids[0]`, else under `ids[1]` — then nothing is written for them in this run. */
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
  /**
   * `occupied`: something the adapter does not know lives at its id; `taken`: another calendar of the list does;
   * `moving`: a move of its datapoints is still open; `held`: it has none yet, and an open move holds its id.
   */
  reason: "occupied" | "taken" | "moving" | "held";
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
  native?: Record<string, unknown>;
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
 * Where the datapoints of an open move live now. Its target can hold a part of them already, or still the
 * folder of another calendar.
 *
 * @param move the open move
 * @returns the id below the instance
 */
function liesAt(move: OpenPlace): string {
  return move.atOldId ? move.ids[0] : move.ids[1];
}

/**
 * Whether an open move is one of a channel of 0.20.x: it goes below a folder. A calendar can hold the id
 * `today`, too — its folder moves to another folder.
 *
 * @param move the open move
 * @returns true for a channel on its way into its calendar's folder
 */
function movesLegacyChannel(move: OpenPlace): boolean {
  const [channel, ...others] = move.ids;
  return CALENDAR_CHANNELS.includes(channel) && others.some(id => id.endsWith(`.${channel}`));
}

/**
 * The calendar folders in the tree: the folders directly below the instance that carry a calendar
 * uid in `native` (a folder the user made himself carries none and is never touched).
 *
 * @param known the own object tree, loaded
 * @param namespace the instance namespace
 * @returns id, uid and former ids of each calendar folder
 */
export function calendarFolders(known: KnownObjects, namespace: string): TreeFolder[] {
  const folders: TreeFolder[] = [];
  for (const full of known.ids()) {
    const id = full.slice(namespace.length + 1);
    const obj = known.get(full) as StoredObject | undefined;
    if (!id.includes(".") && obj?.type === "folder" && obj.native && "uid" in obj.native) {
      const { uid } = obj.native;
      folders.push({ id, uid: typeof uid === "string" ? uid : "", former: formerIds(obj.native) });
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
 * deleted calendar left at its id when it may take that over, or its id while nothing lives there.
 *
 * @param known the own object tree
 * @param namespace the instance namespace
 * @param calendar id and uid of the calendar
 * @param calendars every calendar of the list
 * @param open the open moves
 * @returns the folder id, or why there is none
 */
function folderHome(
  known: KnownObjects,
  namespace: string,
  calendar: Pick<CalendarFolder, "id" | "uid">,
  calendars: readonly TreeCalendar[],
  open: readonly OpenPlace[],
): string | NoPlace {
  const { id, uid } = calendar;
  const folders = calendarFolders(known, namespace);
  const own = folders.filter(f => uid !== "" && f.uid === uid);
  const moving = open.find(move => own.some(f => f.id === liesAt(move)));
  if (moving) {
    return moving.atOldId ? moving.ids[0] : { reason: "moving" };
  }
  const mine = own.find(f => f.id === id) ?? own[0];
  if (mine) {
    return mine.id;
  }
  if (touchesOpen(open, id)) {
    return { reason: "held" };
  }
  const there = folders.find(f => f.id === id);
  if (there) {
    if (there.uid !== "" && calendars.some(c => c.uid === there.uid)) {
      return { reason: "taken" };
    }
    return mayTakeOver(there, calendars.find(c => c.usable && c.id === id)?.former ?? []) ? id : { reason: "occupied" };
  }
  return !known.get(id) && known.ids(id).length === 0 ? id : { reason: "occupied" };
}

/**
 * Bring the tree in line with the calendar list before the run publishes: the folders of deleted
 * calendars go, the folders of calendars with a new id move, and the tree of 0.20.x moves into the
 * folder of the first calendar — or goes, when that calendar was deleted; a calendar whose id cannot
 * be published leaves its folder untouched. What a deleted calendar left stays, too, while a calendar lives
 * where it once was ({@link sharesRecording}) — the log names it. Nothing is touched that belongs to an open
 * move, and nothing is deleted while the list is damaged: a folder without a calendar may be the one of the damaged entry.
 *
 * @param adapter the adapter (object and state I/O, log)
 * @param known the own object tree, loaded; it follows every move
 * @param calendars every calendar of the list ({@link treeCalendars})
 * @param folders the folders of the calendars the run publishes
 * @param open the moves that are still open ({@link openMoves})
 * @param damaged whether the list is damaged (`listDamage`)
 * @returns where each of these calendars lives and what was removed
 */
export async function reconcileCalendarTree(
  adapter: DatapointMoveAdapter,
  known: KnownObjects,
  calendars: readonly TreeCalendar[],
  folders: readonly CalendarFolder[],
  open: readonly OpenPlace[],
  damaged = false,
): Promise<TreeChanges> {
  const ns = adapter.namespace;
  const removed: string[] = [];
  const all = calendarFolders(known, ns);
  const plan = planFolders(
    all.filter(f => !touchesOpen(open, f.id)),
    calendars,
  );
  for (const id of damaged ? [] : plan.removals) {
    const shared = sharesRecording(id, all, plan.removals);
    if (shared) {
      adapter.log.warn(sharedRecordingText(`${ns}.${id}`, `${ns}.${shared.id}`));
      continue;
    }
    await known.remove(id, { recursive: true });
    removed.push(id);
  }
  const going = plan.moves.filter(m => !touchesOpen(open, m.to));
  for (const { uid, from } of going) {
    // noted at the folder before it goes: its recordings stay under a former id also when its calendar has left the list
    const former = calendars.find(c => c.uid === uid)?.former ?? [];
    if (former.length > 0) {
      await known.extend(from, { native: { [FORMER_IDS_KEY]: [...former] } });
    }
  }
  // one list, so the master sees a swap and a chain as a whole
  const moves = going.map(m => ({ from: `${ns}.${m.from}`, to: `${ns}.${m.to}` }));
  await moveDatapoints(adapter, moves, errText, {
    remove: movedAway(known),
    write: (id, obj) => known.replace(id, obj),
  });

  const homes: CalendarHome[] = [];
  for (const folder of folders) {
    const home = folderHome(known, ns, folder, calendars, open);
    if (typeof home === "string" && home !== folder.id) {
      // the move master names a move it refused, `resumeMoves` one that is open
      const from = `${ns}.${home}`;
      if (!moves.some(m => m.from === from) && !open.some(m => liesAt(m) === home)) {
        adapter.log.warn(postponedMoveText(from, `${ns}.${folder.id}`));
      }
    }
    if (folder.uid === FIRST_CALENDAR_UID) {
      homes.push(await legacyHome(adapter, known, folder, home, open));
    } else {
      homes.push(typeof home === "string" ? { id: home, elsewhere: new Map() } : home);
    }
  }

  if (!damaged && !calendars.some(c => c.uid === FIRST_CALENDAR_UID)) {
    for (const ch of legacyChannels(known, ns).filter(id => !touchesOpen(open, id))) {
      await known.remove(ch, { recursive: true });
      removed.push(ch);
    }
  }
  return { homes, removed };
}

/**
 * Where the first calendar lives: the tree of 0.20.x moves into its folder. A channel that stands there
 * already — 0.20.x ran once more after the update — keeps what it has and only gets what it lacks. A channel
 * that cannot move stays where it is and is published there, all five when something else lives at the
 * calendar's id — also the datapoints of a deleted calendar.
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
  // the folder a deleted calendar left at the id: a channel that stands there is not this calendar's to fill
  const left =
    typeof home === "string" &&
    !calendarFolders(known, ns).some(f => f.id === home && f.uid === folder.uid) &&
    CALENDAR_CHANNELS.some(ch => known.get(`${ns}.${home}.${ch}`));
  if (typeof home === "string" && !(left && legacy.length > 0)) {
    id = home;
    const free = legacy.filter(ch => !touchesOpen(open, ch));
    if (free.length > 0) {
      await ensureCalendarFolder(known, { ...folder, id });
      const stands = (ch: string): boolean =>
        (known.get(`${ns}.${id}.${ch}`) as StoredObject | undefined)?.type === "channel";
      for (const fill of [false, true]) {
        const channels = free.filter(ch => stands(ch) === fill);
        const moves = channels.map(ch => ({ from: `${ns}.${ch}`, to: `${ns}.${id}.${ch}` }));
        const results = await moveDatapoints(adapter, moves, errText, {
          fill,
          remove: movedAway(known),
          write: (to, obj) => known.replace(to, obj),
        });
        for (const ch of channels.filter(c => results.get(`${ns}.${c}`)?.blocked)) {
          elsewhere.set(ch, ch);
        }
      }
    }
  } else if (typeof home !== "string" && (home.reason === "moving" || home.reason === "held" || legacy.length === 0)) {
    return home;
  } else {
    adapter.log.warn(legacyStaysText(ns, id, typeof home !== "string" && home.reason === "taken"));
    for (const ch of CALENDAR_CHANNELS) {
      elsewhere.set(ch, legacy.includes(ch) ? ch : undefined);
    }
  }
  for (const { atOldId, ids } of open.filter(movesLegacyChannel)) {
    elsewhere.set(ids[0], atOldId ? ids[0] : undefined);
  }
  return { id, elsewhere };
}
