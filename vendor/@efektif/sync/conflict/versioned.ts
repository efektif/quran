import { canonicalJson, cloneJson, detach, isBoolean, isJson, own, shape, isObject, type Guard, type JsonValue } from "../json.ts";
import { encodeHlc, decodeHlc, type Hlc } from "./hlc.ts";
import { isTag, isTombstones, type Tag } from "./or-set.ts";

type Version = { readonly value: JsonValue; readonly deleted: boolean };

/**
 * A document edited as a whole (workflow, saved query). An edit replaces only
 * the version it was based on, so concurrent edits leave two heads: a fork the
 * app can show, instead of one silently winning.
 */
export type VersionedDoc = {
  /** Current heads, keyed by version id. More than one means concurrent edits. */
  readonly heads: Readonly<Record<Tag, Version>>;
  readonly superseded: Readonly<Record<Tag, 1>>;
};

const isVersion = shape<Version>({ value: isJson, deleted: isBoolean });

export const isVersionedDoc: Guard<VersionedDoc> = (value): value is VersionedDoc =>
  isObject(value) &&
  isObject(value.heads) &&
  Object.entries(value.heads).every(([id, version]) => isTag(id) && isVersion(version)) &&
  isTombstones(value.superseded);

export const emptyVersioned = (): VersionedDoc => ({ heads: {}, superseded: {} });

export type VersionedEdit = {
  /** `null` deletes the document. */
  readonly value: JsonValue | null;
  /** Version the edit started from. Pass it when an editor stays open while syncing. */
  readonly baseVersionId?: string;
  /** Replace every head, ending the conflict. */
  readonly resolve?: boolean;
};

export function versionedEditDelta(doc: VersionedDoc, edit: VersionedEdit, hlc: Hlc): VersionedDoc {
  const base =
    edit.resolve === true
      ? Object.keys(doc.heads)
      : edit.baseVersionId !== undefined
        ? [edit.baseVersionId]
        : visibleHeadIds(doc);
  return {
    heads: { [encodeHlc(hlc)]: { value: cloneJson(edit.value), deleted: edit.value === null } },
    superseded: Object.fromEntries(base.filter((id) => isTag(id)).map((id) => [id, 1 as const])),
  };
}

export const editVersioned = (doc: VersionedDoc, edit: VersionedEdit, hlc: Hlc): VersionedDoc =>
  mergeVersioned(doc, versionedEditDelta(doc, edit, hlc));

export function mergeVersioned(a: VersionedDoc, b: VersionedDoc): VersionedDoc {
  const superseded = { ...a.superseded, ...b.superseded };
  const all = { ...a.heads };
  for (const [id, theirs] of Object.entries(b.heads)) {
    const ours = own(all, id);
    // A reused id means a broken peer; still pick the same side on every device.
    if (ours === undefined || canonicalJson(theirs) > canonicalJson(ours)) all[id] = theirs;
  }
  const heads = Object.entries(all).filter(([id]) => !Object.hasOwn(superseded, id));
  return { heads: Object.fromEntries(heads.sort(([x], [y]) => (x < y ? -1 : 1))), superseded };
}

export type ConflictCopy = { readonly versionId: string; readonly value: JsonValue; readonly at: number };

export type VersionedView = {
  /** `null` when deleted. An edit beats a concurrent delete. */
  readonly value: JsonValue | null;
  readonly versionId: string | null;
  /** Divergent concurrent versions, newest first. Empty when there is no conflict. */
  readonly conflicts: readonly ConflictCopy[];
};

/** Live heads, newest first. */
const liveHeads = (doc: VersionedDoc) =>
  Object.entries(doc.heads)
    .filter(([, version]) => !version.deleted)
    .sort(([a], [b]) => (a > b ? -1 : 1));

/** The version on screen, plus heads nobody can see: identical copies and deletions. */
function visibleHeadIds(doc: VersionedDoc): string[] {
  const shown = liveHeads(doc)[0]?.[1];
  return Object.entries(doc.heads)
    .filter(([, version]) => version.deleted || canonicalJson(version.value) === canonicalJson(shown?.value ?? null))
    .map(([id]) => id);
}

export function readVersioned(doc: VersionedDoc): VersionedView {
  const seen = new Set<string>();
  const distinct = liveHeads(doc).filter(([, version]) => {
    const key = canonicalJson(version.value);
    return !seen.has(key) && seen.add(key);
  });
  const [primary, ...others] = distinct;
  return {
    value: detach(primary?.[1].value ?? null),
    versionId: primary?.[0] ?? null,
    conflicts: others.map(([versionId, version]) => ({
      versionId,
      value: detach(version.value),
      at: decodeHlc(versionId).wall,
    })),
  };
}
