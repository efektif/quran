import { isSyncAppId, type SyncAppId } from "../apps.ts";
import { fromBase64Url, fromUtf8, randomBytes, randomId, toBase64Url, utf8, type Bytes } from "../bytes.ts";
import { SyncError } from "../errors.ts";
import { arrayOf, isString, literal, nullable, parseJson, shape } from "../json.ts";
import { importAesKey, isSealedBox, openText, sealJson, type SealedBox } from "./aead.ts";
import { isKeyGrant, type Access, type KeyGrant } from "./grants.ts";
import { ecdh, generateAgreementKeyPair, hkdf } from "./keys.ts";

export const PAIRING_TTL_MS = 90_000;
export const MAX_PAIRING_TTL_MS = 10 * 60_000;
/** Time to compare codes and approve once the invite has been scanned in time. */
export const PAIRING_APPROVAL_WINDOW_MS = 5 * 60_000;

const PREFIX = "efektif-sync:v1:";

/** Everything in the QR code. No vault id, no vault key, no recovery phrase. */
export type PairingInvite = {
  readonly pairingId: string;
  /** Ephemeral ECDH P-256 public key, raw, base64url. */
  readonly publicKey: string;
  /** Secret shared only through the QR code; the relay never sees it. */
  readonly nonce: string;
  readonly expiresAt: number;
  readonly relayUrl: string;
};

/** Kept in memory by the inviting device. */
export type PendingInvite = { readonly invite: PairingInvite; readonly payload: string; readonly privateKey: CryptoKey };

/** The joining device's long-lived public identity. */
export type PairingDevice = {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly signingKey: string;
  readonly agreementKey: string;
};

export type PairingResponse = { readonly publicKey: string; readonly box: SealedBox };
export type PairingApproval = { readonly box: SealedBox };

export type PairingSession = {
  readonly pairingId: string;
  /** Six digits, identical on both devices unless someone is in the middle. */
  readonly sas: string;
  readonly key: CryptoKey;
};

export type PairingGrant = {
  readonly vaultId: string;
  readonly deviceId: string;
  readonly access: Access;
  readonly apps: readonly SyncAppId[];
  /** One per epoch, oldest first, so existing data stays readable. */
  readonly grants: readonly KeyGrant[];
  /** Full-access devices need it to rotate keys. */
  readonly recoveryPublicKey: string | null;
};

const isPairingDevice = shape<PairingDevice>({
  deviceId: isString,
  deviceName: isString,
  signingKey: isString,
  agreementKey: isString,
});
export const isPairingResponse = shape<PairingResponse>({ publicKey: isString, box: isSealedBox });
export const isPairingApproval = shape<PairingApproval>({ box: isSealedBox });
const isPairingGrant = shape<PairingGrant>({
  vaultId: isString,
  deviceId: isString,
  access: literal("full", "scoped"),
  apps: arrayOf(isSyncAppId),
  grants: arrayOf(isKeyGrant),
  recoveryPublicKey: nullable(isString),
});

const exportRaw = async (key: CryptoKey) =>
  toBase64Url(new Uint8Array(await globalThis.crypto.subtle.exportKey("raw", key)));

async function importRaw(raw: string): Promise<CryptoKey> {
  try {
    const algorithm = { name: "ECDH", namedCurve: "P-256" };
    return await globalThis.crypto.subtle.importKey("raw", fromBase64Url(raw), algorithm, true, []);
  } catch (cause) {
    throw new SyncError("invalid_pairing", "Invalid pairing key.", { cause });
  }
}

export async function createPairingInvite(options: {
  readonly relayUrl: string;
  readonly ttlMs?: number;
  readonly now?: number;
}): Promise<PendingInvite> {
  const ttlMs = options.ttlMs ?? PAIRING_TTL_MS;
  if (!(ttlMs > 0 && ttlMs <= MAX_PAIRING_TTL_MS)) {
    throw new SyncError("invalid_input", "An invite can last at most 10 minutes.");
  }
  const keys = await generateAgreementKeyPair();
  const invite: PairingInvite = {
    pairingId: randomId(),
    publicKey: await exportRaw(keys.publicKey),
    nonce: toBase64Url(randomBytes(16)),
    expiresAt: Math.floor((options.now ?? Date.now()) + ttlMs),
    relayUrl: options.relayUrl,
  };
  return { invite, payload: encodePairingInvite(invite), privateKey: keys.privateKey };
}

export function encodePairingInvite(invite: PairingInvite): string {
  const { pairingId, publicKey, nonce, expiresAt, relayUrl } = invite;
  return PREFIX + [pairingId, publicKey, nonce, expiresAt.toString(36), toBase64Url(utf8(relayUrl))].join(".");
}

export function decodePairingInvite(payload: string): PairingInvite {
  const invalid = () => new SyncError("invalid_pairing", "This is not an Efektif Sync code.");
  const text = payload.trim();
  const parts = text.startsWith(PREFIX) ? text.slice(PREFIX.length).split(".") : [];
  const [pairingId, publicKey, nonce, expiry, relay] = parts;
  if (parts.length !== 5 || !pairingId || !publicKey || !nonce || !expiry || !relay) throw invalid();
  const expiresAt = Number.parseInt(expiry, 36);
  if (!Number.isSafeInteger(expiresAt) || expiresAt.toString(36) !== expiry) throw invalid();
  try {
    if (fromBase64Url(pairingId).length !== 16 || fromBase64Url(nonce).length !== 16) throw invalid();
    if (fromBase64Url(publicKey).length !== 65) throw invalid();
    return { pairingId, publicKey, nonce, expiresAt, relayUrl: fromUtf8(fromBase64Url(relay)) };
  } catch {
    throw invalid();
  }
}

/** New device: answers a scanned code. Show `session.sas`, then wait for the approval. */
export async function acceptPairingInvite(
  payload: string | PairingInvite,
  device: PairingDevice,
  now: number = Date.now(),
): Promise<{ readonly response: PairingResponse; readonly session: PairingSession }> {
  const invite = typeof payload === "string" ? decodePairingInvite(payload) : payload;
  assertNotExpired(invite, now);
  const keys = await generateAgreementKeyPair();
  const publicKey = await exportRaw(keys.publicKey);
  const shared = await ecdh(keys.privateKey, await importRaw(invite.publicKey));
  const session = await deriveSession(invite, publicKey, shared);
  return { session, response: { publicKey, box: await sealJson(session.key, device, sessionContext(session, "join")) } };
}

const consumed = new WeakSet<PendingInvite>();

/** Inviting device: opens the one answer an invite may get. */
export async function openPairingResponse(
  pending: PendingInvite,
  response: PairingResponse,
  now: number = Date.now(),
): Promise<{ readonly session: PairingSession; readonly device: PairingDevice }> {
  if (consumed.has(pending)) throw new SyncError("pairing_used", "This code was already used.");
  assertNotExpired(pending.invite, now);
  consumed.add(pending);
  const shared = await ecdh(pending.privateKey, await importRaw(response.publicKey));
  const session = await deriveSession(pending.invite, response.publicKey, shared);
  const text = await openText(session.key, response.box, sessionContext(session, "join"));
  return { session, device: parseJson(text, isPairingDevice, malformed) };
}

/** Inviting device: call only after a person confirmed that both codes match. */
export async function approvePairing(session: PairingSession, grant: PairingGrant): Promise<PairingApproval> {
  return { box: await sealJson(session.key, grant, sessionContext(session, "approve")) };
}

export async function completePairing(session: PairingSession, approval: PairingApproval): Promise<PairingGrant> {
  const text = await openText(session.key, approval.box, sessionContext(session, "approve"));
  return parseJson(text, isPairingGrant, malformed);
}

const malformed = () => new SyncError("invalid_pairing", "Malformed pairing message.");

function assertNotExpired(invite: PairingInvite, now: number): void {
  if (now >= invite.expiresAt) throw new SyncError("pairing_expired", "This code has expired. Create a new one.");
}

const sessionContext = (session: PairingSession, purpose: "join" | "approve") => ({
  vaultId: "pairing",
  appId: "suite",
  epoch: 0,
  recordId: session.pairingId,
  purpose,
});

async function deriveSession(invite: PairingInvite, joinerKey: string, shared: Bytes): Promise<PairingSession> {
  const transcript = JSON.stringify([
    invite.pairingId,
    invite.publicKey,
    joinerKey,
    invite.expiresAt,
    invite.relayUrl,
  ]);
  const salt = fromBase64Url(invite.nonce);
  const [key, sasBytes] = await Promise.all([
    hkdf(shared, `pairing/session/${transcript}`, { salt }),
    hkdf(shared, `pairing/sas/${transcript}`, { salt, length: 6 }),
  ]);
  // 48 random bits modulo 10^6: the bias is below one in 10^8.
  const sas = sasBytes.reduce((total, byte) => total * 256 + byte, 0) % 1_000_000;
  return { pairingId: invite.pairingId, sas: String(sas).padStart(6, "0"), key: await importAesKey(key) };
}
