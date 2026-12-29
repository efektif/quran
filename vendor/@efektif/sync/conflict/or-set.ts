import { arrayOf, canonicalJson, cloneJson, detach, isJson, literal, own, recordOf, shape, type Guard, type JsonValue } from "../json.ts";
import { decodeHlc, encodeHlc, type Hlc } from "./hlc.ts";

/** An encoded `Hlc`: unique per write. */
export type Tag = string;

export const isTag: Guard<Tag> = (value): value is Tag => {
  try {
    decodeHlc(value as string);
    return typeof value === "string";
  } catch {
    return false;
  }
};

type OrSetEntry = { readonly value: JsonValue; readonly tags: readonly Tag[] };

/**
 * Observed-remove set. Every add has its own tag and a remove only covers the
 * tags it has seen, so an add made at the same time as a remove survives.
 */
export type OrSet = {
  readonly entries: Readonly<Record<string, OrSetEntry>>;
  readonly tombstones: Readonly<Record<Tag, 1>>;
};

export const isTombstones: Guard<Record<Tag, 1>> = (value): value is Record<Tag, 1> =>
  recordOf(literal(1))(value) && Object.keys(value).every((tag) => isTag(tag));

export const isOrSet = shape<OrSet>({
  entries: recordOf(shape<OrSetEntry>({ value: isJson, tags: arrayOf(isTag) })),
  tombstones: isTombstones,
});

export const emptyOrSet = (): OrSet => ({ entries: {}, tombstones: {} });

export const orSetAddDelta = (value: JsonValue, hlc: Hlc): OrSet => ({
  entries: { [canonicalJson(value)]: { value: cloneJson(value), tags: [encodeHlc(hlc)] } },
  tombstones: {},
});

/** `null` when the value is not in the set, i.e. there is nothing to remove. */
export function orSetRemoveDelta(set: OrSet, value: JsonValue): OrSet | null {
  const entry = own(set.entries, canonicalJson(value));
  return entry === undefined
    ? null
    : { entries: {}, tombstones: Object.fromEntries(entry.tags.map((tag) => [tag, 1 as const])) };
}

export const addToOrSet = (set: OrSet, value: JsonValue, hlc: Hlc): OrSet =>
  mergeOrSet(set, orSetAddDelta(value, hlc));

export function removeFromOrSet(set: OrSet, value: JsonValue): OrSet {
  const delta = orSetRemoveDelta(set, value);
  return delta === null ? set : mergeOrSet(set, delta);
}

export function mergeOrSet(a: OrSet, b: OrSet): OrSet {
  const tombstones = { ...a.tombstones, ...b.tombstones };
  const entries: [string, OrSetEntry][] = [];
  for (const key of new Set([...Object.keys(a.entries), ...Object.keys(b.entries)])) {
    const ours = own(a.entries, key);
    const theirs = own(b.entries, key);
    const tags = [...new Set([...(ours?.tags ?? []), ...(theirs?.tags ?? [])])]
      .filter((tag) => !Object.hasOwn(tombstones, tag))
      .sort();
    const entry = ours ?? theirs;
    if (entry !== undefined && tags.length > 0) entries.push([key, { value: entry.value, tags }]);
  }
  return { entries: Object.fromEntries(entries), tombstones };
}

/** Oldest first, by when each value was (first) added; the same order on every device. */
export function readOrSet(set: OrSet): JsonValue[] {
  const ordered = Object.entries(set.entries)
    .map(([key, entry]) => ({ value: entry.value, order: `${entry.tags[0] ?? ""}\n${key}` }))
    .sort((a, b) => (a.order < b.order ? -1 : 1));
  return detach(ordered.map((item) => item.value));
}

export const orSetHas = (set: OrSet, value: JsonValue): boolean => Object.hasOwn(set.entries, canonicalJson(value));
