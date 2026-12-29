import { SyncError } from "../errors.ts";
import { isString, type Guard, shape } from "../json.ts";

/**
 * Hybrid Logical Clock: wall time where clocks agree, a logical counter where
 * they don't. `node` must be unique per writer so two stamps never tie.
 */
export type Hlc = { readonly wall: number; readonly counter: number; readonly node: string };

/** Largest time a JS Date can hold; keeps the encoded form at a fixed width. */
const MAX_WALL = 8_640_000_000_000_000;
const MAX_COUNTER = 9_999_999_999;

const inRange =
  (max: number): Guard<number> =>
  (value): value is number =>
    Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;

export const isHlc = shape<Hlc>({ wall: inRange(MAX_WALL), counter: inRange(MAX_COUNTER), node: isString });

/** Whole milliseconds of an injected clock. */
function readTime(now: number): number {
  const time = Math.floor(now);
  if (!inRange(MAX_WALL)(time)) throw new SyncError("invalid_input", "The system clock gave an invalid time.");
  return time;
}

/** The only way a stamp moves forward: a full counter carries into the next millisecond. */
function stamp(wall: number, counter: number, node: string): Hlc {
  const carry = counter > MAX_COUNTER;
  const next = { wall: carry ? wall + 1 : wall, counter: carry ? 0 : counter, node };
  if (next.wall > MAX_WALL) throw new SyncError("clock_exhausted", "The sync clock cannot move any further.");
  return next;
}

export const createHlc = (node: string, now: number = Date.now()): Hlc => ({
  wall: readTime(now),
  counter: 0,
  node,
});

/** Next stamp for a local event. Never goes back, even if the system clock does. */
export function tickHlc(clock: Hlc, now: number = Date.now()): Hlc {
  const wall = Math.max(clock.wall, readTime(now));
  return stamp(wall, wall === clock.wall ? clock.counter + 1 : 0, clock.node);
}

/**
 * Advances the local clock past a remote stamp. `maxDriftMs` rejects stamps
 * from the future; leave it out where rejecting would make replicas diverge.
 */
export function receiveHlc(
  local: Hlc,
  remote: Hlc,
  now: number = Date.now(),
  options: { readonly maxDriftMs?: number } = {},
): Hlc {
  const time = readTime(now);
  if (options.maxDriftMs !== undefined && remote.wall - time > options.maxDriftMs) {
    throw new SyncError("clock_skew", "The other device's clock is too far ahead.");
  }
  const wall = Math.max(local.wall, remote.wall, time);
  let counter = 0;
  if (wall === local.wall) counter = local.counter + 1;
  if (wall === remote.wall) counter = Math.max(counter, remote.counter + 1);
  return stamp(wall, counter, local.node);
}

/** Total order: negative when `a` is older. */
export function compareHlc(a: Hlc, b: Hlc): number {
  if (a.wall !== b.wall) return a.wall - b.wall;
  if (a.counter !== b.counter) return a.counter - b.counter;
  return a.node === b.node ? 0 : a.node < b.node ? -1 : 1;
}

/** Fixed-width text form; sorts the same way as `compareHlc`. */
export const encodeHlc = (hlc: Hlc): string =>
  `${String(hlc.wall).padStart(16, "0")}.${String(hlc.counter).padStart(10, "0")}.${hlc.node}`;

export function decodeHlc(text: string): Hlc {
  const match = /^(\d{16})\.(\d{10})\.(.*)$/su.exec(text);
  const hlc = { wall: Number(match?.[1]), counter: Number(match?.[2]), node: match?.[3] };
  if (!isHlc(hlc)) throw new SyncError("invalid_input", "Invalid clock stamp.");
  return hlc;
}
