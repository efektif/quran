import { canonicalJson, cloneJson, detach, isJson, own, recordOf, shape, type JsonValue } from "../json.ts";
import { compareHlc, isHlc, type Hlc } from "./hlc.ts";

type StoredEntry = { readonly data: JsonValue; readonly hlc: Hlc };
export type LogEntry = { readonly id: string; readonly at: number; readonly data: JsonValue };

/** Append-only events keyed by id: replaying or importing the same event twice keeps one. */
export type AppendLog = { readonly entries: Readonly<Record<string, StoredEntry>> };

export const isAppendLog = shape<AppendLog>({
  entries: recordOf(shape<StoredEntry>({ data: isJson, hlc: isHlc })),
});

export const emptyLog = (): AppendLog => ({ entries: {} });

export const appendToLog = (log: AppendLog, id: string, data: JsonValue, hlc: Hlc): AppendLog =>
  mergeLog(log, { entries: { [id]: { data: cloneJson(data), hlc } } });

/** Entries never change, so when two devices reuse an id the earliest one stands. */
export function mergeLog(a: AppendLog, b: AppendLog): AppendLog {
  const kept = Object.entries(b.entries).map(([id, theirs]) => {
    const ours = own(a.entries, id);
    if (ours === undefined) return [id, theirs] as const;
    const order = compareHlc(ours.hlc, theirs.hlc) || (canonicalJson(ours) <= canonicalJson(theirs) ? -1 : 1);
    return [id, order < 0 ? ours : theirs] as const;
  });
  return { entries: { ...a.entries, ...Object.fromEntries(kept) } };
}

/** Oldest first. */
export function readLog(log: AppendLog): LogEntry[] {
  return Object.entries(log.entries)
    .sort(([idA, a], [idB, b]) => compareHlc(a.hlc, b.hlc) || (idA < idB ? -1 : 1))
    .map(([id, entry]) => ({ id, at: entry.hlc.wall, data: detach(entry.data) }));
}
