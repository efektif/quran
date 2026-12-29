import { isSyncAppId, type SyncAppId } from "../apps.ts";
import { fromBase64Url, toBase64Url, type Bytes } from "../bytes.ts";
import { SyncError } from "../errors.ts";
import { isCount, isObject, isString, literal, parseJson, recordOf, shape, type Guard } from "../json.ts";
import { importAesKey, isSealedBox, openText, sealJson, type SealedBox } from "./aead.ts";
import {
  deriveAppKey,
  deriveCertKey,
  deriveMemberKey,
  ecdh,
  exportPublicKey,
  generateAgreementKeyPair,
  hkdf,
  hmac,
  importPublicKey,
  verifyHmac,
} from "./keys.ts";

/**
 * What a device may open in one epoch. `full` devices hold the vault key and
 * can add or revoke devices; `scoped` devices hold only their apps' keys.
 */
export type KeyGrant =
  | { readonly access: "full"; readonly epoch: number; readonly vaultKey: string }
  | {
      readonly access: "scoped";
      readonly epoch: number;
      readonly memberKey: string;
      readonly appKeys: Readonly<Record<string, string>>;
    };

export type Access = KeyGrant["access"];

const isFullGrant = shape<Extract<KeyGrant, { access: "full" }>>({
  access: literal("full"),
  epoch: isCount,
  vaultKey: isString,
});
const isScopedGrant = shape<Extract<KeyGrant, { access: "scoped" }>>({
  access: literal("scoped"),
  epoch: isCount,
  memberKey: isString,
  appKeys: recordOf(isString),
});
export const isKeyGrant: Guard<KeyGrant> = (value): value is KeyGrant => isFullGrant(value) || isScopedGrant(value);

export async function scopeGrant(
  vaultKey: Bytes,
  epoch: number,
  apps: readonly SyncAppId[],
): Promise<KeyGrant> {
  const appKeys = await Promise.all(
    apps.map(async (app) => [app, toBase64Url(await deriveAppKey(vaultKey, epoch, app))] as const),
  );
  return {
    access: "scoped",
    epoch,
    memberKey: toBase64Url(await deriveMemberKey(vaultKey, epoch)),
    appKeys: Object.fromEntries(appKeys),
  };
}

export async function grantFor(
  access: Access,
  apps: readonly SyncAppId[],
  vaultKey: Bytes,
  epoch: number,
): Promise<KeyGrant> {
  return access === "full"
    ? { access, epoch, vaultKey: toBase64Url(vaultKey) }
    : scopeGrant(vaultKey, epoch, apps);
}

export async function appKeyFrom(grant: KeyGrant, appId: SyncAppId): Promise<Bytes> {
  if (grant.access === "full") return deriveAppKey(fromBase64Url(grant.vaultKey), grant.epoch, appId);
  const key = isSyncAppId(appId) && Object.hasOwn(grant.appKeys, appId) ? grant.appKeys[appId] : undefined;
  if (key === undefined) throw new SyncError("insufficient_access", "This device has no key for that app.");
  return fromBase64Url(key);
}

export async function memberKeyFrom(grant: KeyGrant): Promise<Bytes> {
  return grant.access === "full"
    ? deriveMemberKey(fromBase64Url(grant.vaultKey), grant.epoch)
    : fromBase64Url(grant.memberKey);
}

/**
 * Mixed into the wrapping of the *next* epoch's grant. The relay knows every
 * device's public key, so without this it could hand out a key of its own.
 */
export async function chainKeyFrom(grant: KeyGrant): Promise<Bytes> {
  return grant.access === "full"
    ? hkdf(fromBase64Url(grant.vaultKey), "rotation-chain/full")
    : hkdf(fromBase64Url(grant.memberKey), "rotation-chain/scoped");
}

/** A key grant encrypted to one recipient's ECDH key. */
export type WrappedGrant = {
  readonly epoch: number;
  readonly ephemeralKey: string;
  readonly box: SealedBox;
};

export const isWrappedGrant = shape<WrappedGrant>({ epoch: isCount, ephemeralKey: isString, box: isSealedBox });

type WrapTarget = {
  readonly vaultId: string;
  /** `device:<id>` or `recovery`. */
  readonly recipient: string;
  /** From the recipient's previous grant, see `chainKeyFrom`. */
  readonly chainKey: Bytes;
};

const wrapContext = (target: WrapTarget, epoch: number, ephemeralKey: string) => ({
  vaultId: target.vaultId,
  appId: "suite",
  epoch,
  recordId: target.recipient,
  purpose: `key-grant:${ephemeralKey}`,
});

const wrapKey = async (shared: Bytes, target: WrapTarget) =>
  importAesKey(await hkdf(shared, "key-grant", { salt: target.chainKey }));

export async function wrapGrant(
  grant: KeyGrant,
  recipientKey: string,
  target: WrapTarget,
): Promise<WrappedGrant> {
  const ephemeral = await generateAgreementKeyPair();
  const ephemeralKey = await exportPublicKey(ephemeral.publicKey);
  const shared = await ecdh(ephemeral.privateKey, await importPublicKey(recipientKey, "agreement"));
  const key = await wrapKey(shared, target);
  return {
    epoch: grant.epoch,
    ephemeralKey,
    box: await sealJson(key, grant, wrapContext(target, grant.epoch, ephemeralKey)),
  };
}

export async function unwrapGrant(
  wrapped: WrappedGrant,
  recipientPrivateKey: CryptoKey,
  target: WrapTarget,
): Promise<KeyGrant> {
  const shared = await ecdh(recipientPrivateKey, await importPublicKey(wrapped.ephemeralKey, "agreement"));
  const key = await wrapKey(shared, target);
  const text = await openText(key, wrapped.box, wrapContext(target, wrapped.epoch, wrapped.ephemeralKey));
  const grant = parseJson(text, isKeyGrant, () => new SyncError("decrypt_failed", "Malformed key grant."));
  if (grant.epoch !== wrapped.epoch) throw new SyncError("decrypt_failed", "Key grant epoch mismatch.");
  return grant;
}

// --- Recovery root ---------------------------------------------------------

/**
 * First epoch's key plus a recovery keypair, sealed with the phrase-derived
 * key. Later epochs are wrapped to the recovery *public* key, so any full
 * device can rotate without ever knowing the phrase.
 */
export type RecoveryRoot = { readonly vaultKey: string; readonly privateKey: JsonWebKey; readonly publicKey: string };

const isRecoveryRoot = shape<RecoveryRoot>({ vaultKey: isString, privateKey: isObject, publicKey: isString });
const rootContext = (vaultId: string) => ({ vaultId, appId: "suite", epoch: 1, recordId: "recovery-root" });

export const sealRecoveryRoot = (key: CryptoKey, vaultId: string, root: RecoveryRoot): Promise<SealedBox> =>
  sealJson(key, root, rootContext(vaultId));

export async function openRecoveryRoot(key: CryptoKey, vaultId: string, box: SealedBox): Promise<RecoveryRoot> {
  return parseJson(
    await openText(key, box, rootContext(vaultId)),
    isRecoveryRoot,
    () => new SyncError("decrypt_failed", "Malformed recovery data."),
  );
}

// --- Device certificates ---------------------------------------------------

export type DeviceCert = { readonly epoch: number; readonly mac: string };
export const isDeviceCert = shape<DeviceCert>({ epoch: isCount, mac: isString });

export type CertifiedDevice = {
  readonly deviceId: string;
  readonly signingKey: string;
  readonly agreementKey: string;
  readonly access: Access;
  readonly apps: readonly SyncAppId[];
};

const certMessage = (vaultId: string, epoch: number, device: CertifiedDevice) =>
  JSON.stringify([
    vaultId,
    epoch,
    device.deviceId,
    device.signingKey,
    device.agreementKey,
    device.access,
    [...device.apps].sort(),
  ]);

export async function certifyDevice(
  vaultKey: Bytes,
  epoch: number,
  vaultId: string,
  device: CertifiedDevice,
): Promise<DeviceCert> {
  const mac = await hmac(await deriveCertKey(vaultKey, epoch), certMessage(vaultId, epoch, device));
  return { epoch, mac: toBase64Url(mac) };
}

export async function verifyDeviceCert(
  vaultKey: Bytes,
  epoch: number,
  vaultId: string,
  device: CertifiedDevice & { readonly cert: DeviceCert },
): Promise<boolean> {
  if (device.cert.epoch !== epoch) return false;
  try {
    const mac = fromBase64Url(device.cert.mac);
    return await verifyHmac(await deriveCertKey(vaultKey, epoch), certMessage(vaultId, epoch, device), mac);
  } catch {
    return false;
  }
}
