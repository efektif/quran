import { canonicalJson, cloneJson, detach, isBoolean, isJson, own, recordOf, shape, type JsonValue } from "../json.ts";
import { compareHlc, isHlc, type Hlc } from "./hlc.ts";

type LwwField = { readonly value: JsonValue; readonly deleted: boolean; readonly hlc: Hlc };

/** Each field keeps its latest write, so changing theme and language on two devices keeps both. */
export type LwwMap = { readonly fields: Readonly<Record<string, LwwField>> };

export const isLwwMap = shape<LwwMap>({
  fields: recordOf(shape<LwwField>({ value: isJson, deleted: isBoolean, hlc: isHlc })),
});

export const emptyLww = (): LwwMap => ({ fields: {} });

export const setLww = (map: LwwMap, field: string, value: JsonValue, hlc: Hlc): LwwMap =>
  mergeLww(map, { fields: { [field]: { value: cloneJson(value), deleted: false, hlc } } });

export const deleteLww = (map: LwwMap, field: string, hlc: Hlc): LwwMap =>
  mergeLww(map, { fields: { [field]: { value: null, deleted: true, hlc } } });

export function mergeLww(a: LwwMap, b: LwwMap): LwwMap {
  const winners = Object.entries(b.fields).map(([name, theirs]) => {
    const ours = own(a.fields, name);
    return [name, ours !== undefined && !wins(theirs, ours) ? ours : theirs] as const;
  });
  return { fields: { ...a.fields, ...Object.fromEntries(winners) } };
}

function wins(candidate: LwwField, current: LwwField): boolean {
  const order = compareHlc(candidate.hlc, current.hlc);
  // Equal stamps mean a broken peer; still pick the same side on every device.
  return order !== 0 ? order > 0 : canonicalJson(candidate) > canonicalJson(current);
}

export function readLww(map: LwwMap): Record<string, JsonValue> {
  return detach(
    Object.fromEntries(
      Object.entries(map.fields)
        .filter(([, field]) => !field.deleted)
        .map(([name, field]) => [name, field.value]),
    ),
  );
}
