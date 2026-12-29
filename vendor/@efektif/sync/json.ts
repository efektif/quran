import { SyncError } from "./errors.ts";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/** Detached JSON copy, so a caller mutating its object later cannot change synced state. */
export function cloneJson(value: JsonValue): JsonValue {
  const text: string | undefined = JSON.stringify(value);
  if (text === undefined) throw new SyncError("invalid_input", "Value is not JSON.");
  return JSON.parse(text) as JsonValue;
}

/**
 * Deep copy of data that is already JSON, for views handed to callers. JSON
 * rather than `structuredClone`, which not every React Native runtime has.
 */
export const detach = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** JSON with sorted object keys: equal values always give equal strings. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Own-property read: a synced key named `constructor` must not resolve to Object.prototype. */
export function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export type Guard<T> = (value: unknown) => value is T;

export const isString: Guard<string> = (value): value is string => typeof value === "string";
export const isBoolean: Guard<boolean> = (value): value is boolean => typeof value === "boolean";
/** Non-negative safe integer: every number on the wire is a count, epoch, cursor or time. */
export const isCount: Guard<number> = (value): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;
export const isJson: Guard<JsonValue> = (value): value is JsonValue => value !== undefined;
export const isObject: Guard<Record<string, unknown>> = (value): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const literal =
  <const T extends readonly (string | number | boolean)[]>(...allowed: T): Guard<T[number]> =>
  (value): value is T[number] =>
    (allowed as readonly unknown[]).includes(value);

export const nullable =
  <T>(guard: Guard<T>): Guard<T | null> =>
  (value): value is T | null =>
    value === null || guard(value);

export const arrayOf =
  <T>(guard: Guard<T>): Guard<T[]> =>
  (value): value is T[] =>
    Array.isArray(value) && value.every((item) => guard(item));

export const recordOf =
  <T>(guard: Guard<T>): Guard<Record<string, T>> =>
  (value): value is Record<string, T> =>
    isObject(value) && Object.values(value).every((item) => guard(item));

export const shape =
  <T extends object>(guards: { readonly [K in keyof T]-?: Guard<T[K]> }): Guard<T> =>
  (value): value is T =>
    isObject(value) &&
    (Object.keys(guards) as (keyof T & string)[]).every((key) =>
      guards[key](Object.hasOwn(value, key) ? value[key] : undefined),
    );

export function parseJson<T>(text: string, guard: Guard<T>, onError: () => SyncError): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw onError();
  }
  if (!guard(value)) throw onError();
  return value;
}
