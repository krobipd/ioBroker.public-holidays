// The folders follow their calendars: one rule for the run and the card's red box.
//
// The uid in a folder's `native` binds it to its calendar (design decision 20): a calendar that gets
// a new id takes its folder along, a deleted calendar takes it away. A folder whose calendar is gone
// stays only when a calendar without a folder of its own now holds its id — the same datapoints live
// on under the same ids. Not when they came from another id: they go on recording under that one, which
// the new calendar knows nothing of, so the next calendar there would write into the same series.
import type { TreeCalendar } from "./calendar-records";

/** A calendar folder in the object tree. */
export interface TreeFolder {
  /** The folder id below the instance. */
  id: string;
  /** The calendar uid in its `native` ("" for none). */
  uid: string;
  /** The ids its calendar had before, as its `native` notes them. */
  former: readonly string[];
}

/** A folder that moves to the new id of its calendar. */
export interface FolderMove {
  /** The calendar's uid. */
  uid: string;
  /** The folder id so far. */
  from: string;
  /** The folder id after the move. */
  to: string;
}

/** What the calendar list does to the calendar folders. */
export interface FolderPlan {
  /** The folders that move, in folder order. */
  moves: FolderMove[];
  /** The ids of the folders that go. */
  removals: string[];
}

/**
 * Whether a calendar without a folder of its own may go on with the one a deleted calendar left at its id:
 * not when that one came from an id the calendar never had — its recordings go on under that id.
 *
 * @param folder the folder at the calendar's id
 * @param former the ids the calendar had before
 * @returns true when the datapoints live on for the calendar
 */
export function mayTakeOver(folder: TreeFolder, former: readonly string[]): boolean {
  return folder.former.every(id => id === folder.id || former.includes(id));
}

/**
 * What the calendar list does to the calendar folders: a folder whose calendar holds a new id moves
 * there; a folder whose calendar is gone goes, unless a calendar without a folder of its own holds
 * its id and may take it over ({@link mayTakeOver}). A calendar whose id cannot be published leaves its
 * folder untouched. Whether a target is free is not decided here: the fleet's move master never writes over another object (datapoint-move.ts). Of
 * two folders with one uid, the one at the calendar's id (else the first) is the calendar's; the other
 * counts as one without a calendar.
 *
 * @param folders the calendar folders in the tree
 * @param calendars the calendars of the list ({@link treeCalendars})
 * @returns the moves and the folders that go
 */
export function planFolders(folders: readonly TreeFolder[], calendars: readonly TreeCalendar[]): FolderPlan {
  const byUid = new Map<string, TreeCalendar>();
  const byId = new Map<string, TreeCalendar>();
  for (const c of calendars) {
    if (c.uid) {
      byUid.set(c.uid, c);
    }
    if (c.usable) {
      byId.set(c.id, c);
    }
  }
  const owned = new Map<string, TreeFolder>();
  for (const f of folders) {
    if (f.uid && byUid.get(f.uid)?.id === f.id) {
      owned.set(f.uid, f);
    }
  }
  for (const f of folders) {
    if (f.uid && byUid.has(f.uid) && !owned.has(f.uid)) {
      owned.set(f.uid, f);
    }
  }
  const ownerOf = new Map<string, TreeCalendar>();
  for (const [uid, f] of owned) {
    ownerOf.set(f.id, byUid.get(uid) as TreeCalendar);
  }
  const moves: FolderMove[] = [];
  const removals: string[] = [];
  for (const f of folders) {
    const calendar = ownerOf.get(f.id);
    if (calendar) {
      if (calendar.usable && calendar.id !== f.id) {
        moves.push({ uid: f.uid, from: f.id, to: calendar.id });
      }
      continue;
    }
    const holder = byId.get(f.id);
    if (!holder || owned.has(holder.uid) || !mayTakeOver(f, holder.former)) {
      removals.push(f.id);
    }
  }
  return { moves, removals };
}

/**
 * The folder that stays although a folder that would go has lived at one id with it, now or before: their
 * datapoints can record into one series, and deleting the recorded values of one would delete the other's.
 *
 * @param id the folder that would go
 * @param folders the calendar folders in the tree
 * @param removals every folder that would go
 * @returns the folder that stays, undefined when none shares an id
 */
export function sharesRecording(
  id: string,
  folders: readonly TreeFolder[],
  removals: readonly string[],
): TreeFolder | undefined {
  const gone = [id, ...(folders.find(f => f.id === id)?.former ?? [])];
  return folders.find(f => !removals.includes(f.id) && [f.id, ...f.former].some(held => gone.includes(held)));
}
