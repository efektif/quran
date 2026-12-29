import type { SyncAppId } from "../apps.ts";
import { randomId } from "../bytes.ts";
import { SyncError } from "../errors.ts";
import { cloneJson, literal, type Guard, type JsonValue } from "../json.ts";
import { appendToLog, emptyLog, isAppendLog, mergeLog, readLog, type AppendLog, type LogEntry } from "./append-log.ts";
import type { Hlc } from "./hlc.ts";
import { deleteLww, emptyLww, isLwwMap, mergeLww, readLww, setLww, type LwwMap } from "./lww.ts";
import { emptyOrSet, isOrSet, mergeOrSet, orSetAddDelta, orSetRemoveDelta, readOrSet, type OrSet } from "./or-set.ts";
import {
  currentKhatam,
  emptyQuran,
  isQuranState,
  markAyahsRead,
  mergeQuran,
  readQuran,
  setLastRead,
  startKhatam,
  type AyahPosition,
  type QuranState,
  type QuranView,
} from "./quran.ts";
import {
  emptyVersioned,
  isVersionedDoc,
  mergeVersioned,
  readVersioned,
  versionedEditDelta,
  type VersionedDoc,
  type VersionedEdit,
  type VersionedView,
} from "./versioned.ts";

export type RecordStates = {
  lww: LwwMap;
  "or-set": OrSet;
  log: AppendLog;
  quran: QuranState;
  versioned: VersionedDoc;
};

export type RecordViews = {
  lww: Record<string, JsonValue>;
  "or-set": JsonValue[];
  log: LogEntry[];
  quran: QuranView;
  versioned: VersionedView;
};

export type RecordType = keyof RecordStates;
export const isRecordType = literal("lww", "or-set", "log", "quran", "versioned");

type Resolver<State, View> = {
  empty(): State;
  is: Guard<State>;
  /** Commutative, associative and idempotent, so order and duplicates never matter. */
  merge(a: State, b: State): State;
  read(state: State): View;
};

const RESOLVERS: { readonly [T in RecordType]: Resolver<RecordStates[T], RecordViews[T]> } = {
  lww: { empty: emptyLww, is: isLwwMap, merge: mergeLww, read: readLww },
  "or-set": { empty: emptyOrSet, is: isOrSet, merge: mergeOrSet, read: readOrSet },
  log: { empty: emptyLog, is: isAppendLog, merge: mergeLog, read: readLog },
  quran: { empty: emptyQuran, is: isQuranState, merge: mergeQuran, read: readQuran },
  versioned: { empty: emptyVersioned, is: isVersionedDoc, merge: mergeVersioned, read: readVersioned },
};

export const resolverFor = <T extends RecordType>(type: T): Resolver<RecordStates[T], RecordViews[T]> =>
  RESOLVERS[type];

type Target<T extends RecordType, App extends SyncAppId = SyncAppId> = {
  readonly type: T;
  readonly appId: App;
  readonly recordId: string;
};

export type SyncChange =
  /** Preferences: each field resolves on its own. */
  | (Target<"lww"> & { readonly set?: Readonly<Record<string, JsonValue>>; readonly remove?: readonly string[] })
  /** Favorites, bookmarks, tags. */
  | (Target<"or-set"> & { readonly add?: JsonValue; readonly remove?: JsonValue })
  /** History. Pass `entryId` when the event already has a stable id. */
  | (Target<"log"> & { readonly entryId?: string; readonly data: JsonValue })
  | (Target<"quran", "quran"> & {
      /**
       * Pass `at` (ms) when the position was read before this call, so a read
       * queued late does not beat a newer one. A time in the future counts as now.
       */
      readonly lastRead?: AyahPosition & { readonly at?: number };
      /** Counts towards `khatam`, or the current one. */
      readonly read?: { readonly khatam?: number; readonly from: AyahPosition; readonly to: AyahPosition };
      readonly startKhatam?: number | "next";
    })
  | (Target<"versioned"> & VersionedEdit);

/**
 * Copy of a change that shares nothing with the caller's objects. Take it
 * before the first `await`, so a later mutation cannot alter what is queued.
 */
export function detachChange(change: SyncChange): SyncChange {
  switch (change.type) {
    case "lww":
      return {
        ...change,
        ...(change.set && {
          set: Object.fromEntries(Object.entries(change.set).map(([field, value]) => [field, cloneJson(value)])),
        }),
        ...(change.remove && { remove: [...change.remove] }),
      };
    case "or-set":
      return {
        ...change,
        ...(change.add !== undefined && { add: cloneJson(change.add) }),
        ...(change.remove !== undefined && { remove: cloneJson(change.remove) }),
      };
    case "log":
      return { ...change, data: cloneJson(change.data) };
    case "quran":
      return {
        ...change,
        ...(change.lastRead && { lastRead: { ...change.lastRead } }),
        ...(change.read && { read: { ...change.read, from: { ...change.read.from }, to: { ...change.read.to } } }),
      };
    case "versioned":
      return { ...change, value: cloneJson(change.value) };
  }
}

/** The stamp of something that happened at `at`, never later than `hlc`. */
function stampAt(hlc: Hlc, at: number | undefined): Hlc {
  if (at === undefined) return hlc;
  if (!Number.isFinite(at) || at < 0) throw new SyncError("invalid_input", "Invalid reading time.");
  const wall = Math.floor(at);
  return wall < hlc.wall ? { wall, counter: 0, node: hlc.node } : hlc;
}

/**
 * Turns a change into a delta: a small state that only holds the change.
 * Applying one is an ordinary merge. `null` means there is nothing to do.
 */
export function buildDelta<T extends RecordType>(
  change: SyncChange & { readonly type: T },
  current: RecordStates[T],
  hlc: Hlc,
): RecordStates[T] | null;
export function buildDelta(
  change: SyncChange,
  current: RecordStates[RecordType],
  hlc: Hlc,
): RecordStates[RecordType] | null {
  switch (change.type) {
    case "lww": {
      let delta = emptyLww();
      for (const [field, value] of Object.entries(change.set ?? {})) delta = setLww(delta, field, value, hlc);
      for (const field of change.remove ?? []) {
        if (Object.hasOwn(delta.fields, field)) {
          throw new SyncError("invalid_input", "A field cannot be set and removed in one change.");
        }
        delta = deleteLww(delta, field, hlc);
      }
      return Object.keys(delta.fields).length > 0 ? delta : null;
    }
    case "or-set": {
      const removed = change.remove === undefined ? null : orSetRemoveDelta(current as OrSet, change.remove);
      const added = change.add === undefined ? null : orSetAddDelta(change.add, hlc);
      return removed !== null && added !== null ? mergeOrSet(removed, added) : (removed ?? added);
    }
    case "log":
      return appendToLog(emptyLog(), change.entryId ?? randomId(), change.data, hlc);
    case "quran": {
      let cycle = currentKhatam(current as QuranState);
      let delta = emptyQuran();
      if (change.startKhatam !== undefined) {
        cycle = change.startKhatam === "next" ? cycle + 1 : change.startKhatam;
        delta = startKhatam(delta, cycle);
      }
      if (change.lastRead !== undefined) {
        delta = setLastRead(delta, change.lastRead, stampAt(hlc, change.lastRead.at));
      }
      if (change.read !== undefined) {
        delta = markAyahsRead(delta, change.read.khatam ?? cycle, change.read.from, change.read.to);
      }
      return delta.lastRead === null && Object.keys(delta.khatams).length === 0 ? null : delta;
    }
    case "versioned":
      return versionedEditDelta(current as VersionedDoc, change, hlc);
  }
}
