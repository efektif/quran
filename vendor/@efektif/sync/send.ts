/**
 * Send to device: a short text or link from one device to the others of the
 * same vault. Items are fields of one LWW record per app, so they travel
 * encrypted like any other change, and dismissing one leaves a tombstone that
 * drops its content on every device.
 */
import type { SyncAppId } from "./apps.ts";
import { randomId, utf8 } from "./bytes.ts";
import type { SyncEngine, SyncedDevice } from "./engine.ts";
import { SyncError } from "./errors.ts";
import { isObject, type JsonValue } from "./json.ts";

/** UTF-8 bytes of `content`. */
export const MAX_SEND_BYTES = 64 * 1024;
export const MAX_SEND_TITLE_LENGTH = 200;
export const DEFAULT_SEND_TTL_MS = 7 * 24 * 60 * 60_000;

export type SendKind = "text" | "url";

export type SendItem = {
  readonly id: string;
  readonly kind: SendKind;
  readonly content: string;
  readonly title?: string;
  readonly fromDeviceId: string;
  readonly fromDeviceName?: string;
  /** `null`: every other device. */
  readonly targetDeviceId: string | null;
  readonly createdAt: number;
  readonly expiresAt: number;
};

export type SendInput = {
  readonly content: string;
  readonly title?: string;
  readonly targetDeviceId?: string | null;
  readonly ttlMs?: number;
};

const record = (appId: SyncAppId) => ({ type: "lww", appId, recordId: "send" }) as const;

/**
 * The address to open, or `null` unless all of `content` is an http(s) link.
 * Check it again when showing a link: never trust `kind` alone.
 */
export function safeLinkUrl(content: string): string | null {
  const text = content.trim();
  if (!/^https?:\/\/\S+$/i.test(text)) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function isSendItem(value: unknown): value is SendItem {
  if (!isObject(value)) return false;
  const item = value as Partial<Record<keyof SendItem, unknown>>;
  return (
    typeof item.id === "string" &&
    (item.kind === "text" || item.kind === "url") &&
    typeof item.content === "string" &&
    utf8(item.content).length <= MAX_SEND_BYTES &&
    (item.title === undefined || typeof item.title === "string") &&
    typeof item.fromDeviceId === "string" &&
    (item.fromDeviceName === undefined || typeof item.fromDeviceName === "string") &&
    (item.targetDeviceId === null || typeof item.targetDeviceId === "string") &&
    typeof item.createdAt === "number" &&
    typeof item.expiresAt === "number"
  );
}

const stored = (engine: SyncEngine, appId: SyncAppId): [string, JsonValue][] =>
  Object.entries(engine.getRecord(appId, "lww", "send") ?? {});

/** Queues an item. Call `sync()` to deliver it. */
export async function sendToDevice(
  engine: SyncEngine,
  appId: SyncAppId,
  input: SendInput,
  now: number = Date.now(),
): Promise<SendItem> {
  const { deviceId, deviceName } = engine.getState();
  if (deviceId === null) throw new SyncError("not_initialized", "Create or join a vault first.");
  const content = input.content.trim();
  if (content === "") throw new SyncError("invalid_input", "There is nothing to send.");
  if (utf8(content).length > MAX_SEND_BYTES) {
    throw new SyncError("invalid_input", "This is too long to send (64 KB at most).");
  }
  const title = input.title?.trim().slice(0, MAX_SEND_TITLE_LENGTH);
  const item: SendItem = {
    id: randomId(),
    kind: safeLinkUrl(content) === null ? "text" : "url",
    content,
    ...(title && { title }),
    fromDeviceId: deviceId,
    ...(deviceName && { fromDeviceName: deviceName }),
    targetDeviceId: input.targetDeviceId ?? null,
    createdAt: Math.floor(now),
    expiresAt: Math.floor(now + (input.ttlMs ?? DEFAULT_SEND_TTL_MS)),
  };
  const expired = stored(engine, appId)
    .filter(([, value]) => isSendItem(value) && value.expiresAt <= now)
    .map(([id]) => id);
  await engine.enqueueChange({ ...record(appId), set: { [item.id]: item }, remove: expired });
  return item;
}

/** What other devices sent to this one, newest first. */
export function readInbox(engine: SyncEngine, appId: SyncAppId, now: number = Date.now()): SendItem[] {
  const { deviceId } = engine.getState();
  if (deviceId === null) return [];
  return stored(engine, appId)
    .flatMap(([id, value]) => (isSendItem(value) && value.id === id ? [value] : []))
    .filter(
      (item) =>
        item.fromDeviceId !== deviceId &&
        (item.targetDeviceId === null || item.targetDeviceId === deviceId) &&
        item.expiresAt > now,
    )
    .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1));
}

/** Removes an item everywhere. Call `sync()` to tell the others. */
export async function dismissSend(engine: SyncEngine, appId: SyncAppId, id: string): Promise<void> {
  if (!stored(engine, appId).some(([field]) => field === id)) return;
  await engine.enqueueChange({ ...record(appId), remove: [id] });
}

/** The other devices that can receive this app's items. Asks the relay. */
export async function listSendTargets(engine: SyncEngine, appId: SyncAppId): Promise<SyncedDevice[]> {
  const devices = await engine.listDevices();
  return devices.filter(
    (device) => !device.current && device.revokedAt === null && device.verified !== false && device.apps.includes(appId),
  );
}
