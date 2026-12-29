import { isSyncAppId, type SyncAppId } from "../apps.ts";
import type { EncryptedAccountBackup } from "../crypto/account-backup.ts";
import { isSealedBox, type SealedBox } from "../crypto/aead.ts";
import {
  isDeviceCert,
  isWrappedGrant,
  type CertifiedDevice,
  type DeviceCert,
  type WrappedGrant,
} from "../crypto/grants.ts";
import type { PairingApproval, PairingResponse } from "../crypto/pairing.ts";
import { arrayOf, isCount, isString, literal, nullable, shape } from "../json.ts";

/** Identifies and signs for one device. */
export type DeviceAuth = { readonly vaultId: string; readonly deviceId: string; readonly signingKey: CryptoKey };

export type DeviceRecord = CertifiedDevice & {
  /** Device name, encrypted: the relay cannot read it. */
  readonly name: SealedBox;
  readonly cert: DeviceCert;
};
export type ListedDevice = DeviceRecord & { readonly createdAt: number; readonly revokedAt: number | null };

export type EncryptedOp = {
  readonly opId: string;
  readonly deviceId: string;
  readonly appId: string;
  /** Keyed hash of the record name. */
  readonly recordId: string;
  readonly epoch: number;
  readonly box: SealedBox;
};
export type SequencedOp = EncryptedOp & { readonly seq: number };

export type PullPage = {
  readonly ops: readonly SequencedOp[];
  /** Pass as `since` for the next page. */
  readonly cursor: number;
  /** Highest sequence number in the vault. */
  readonly head: number;
  readonly hasMore: boolean;
  readonly epoch: number;
};

export type EncryptedSnapshot = {
  readonly appId: string;
  readonly epoch: number;
  /** The snapshot includes every operation up to here. */
  readonly cursor: number;
  readonly box: SealedBox;
};

export type VaultCreation = {
  readonly recoveryVerifier: string;
  readonly recoveryRoot: SealedBox;
  readonly device: DeviceRecord;
};

export type RecoveryData = {
  readonly epoch: number;
  readonly root: SealedBox;
  /** Epoch 2 and up, in order. */
  readonly grants: readonly WrappedGrant[];
};

export type RotatedDevice = {
  readonly deviceId: string;
  readonly name: SealedBox;
  readonly cert: DeviceCert;
  readonly grant: WrappedGrant;
};

/** Revocation and re-keying are one request, so there is no moment with only one of them done. */
export type KeyRotation = {
  readonly rotationId: string;
  readonly epoch: number;
  readonly revoke: readonly string[];
  /** Every device that stays, including the sender. */
  readonly devices: readonly RotatedDevice[];
  readonly recoveryGrant: WrappedGrant;
};

/** What the engine needs from a relay. The relay is never trusted with plaintext. */
export interface SyncTransport {
  /** Goes into pairing codes. */
  readonly relayUrl: string;

  createVault(auth: DeviceAuth, vault: VaultCreation): Promise<void>;
  fetchRecovery(vaultId: string, recoveryAuthKey: string): Promise<RecoveryData>;

  /** Signed by a full-access member, or by the new device itself with the recovery key. */
  registerDevice(auth: DeviceAuth, device: DeviceRecord, recoveryAuthKey?: string): Promise<void>;
  listDevices(auth: DeviceAuth): Promise<{ readonly epoch: number; readonly devices: readonly ListedDevice[] }>;
  revokeDevices(auth: DeviceAuth, rotation: KeyRotation): Promise<void>;
  /** Grants for this device newer than `sinceEpoch`, oldest first. */
  fetchKeyGrants(auth: DeviceAuth, sinceEpoch: number): Promise<readonly WrappedGrant[]>;

  /** Idempotent per `opId`. Fails with `stale_epoch` after a key rotation. */
  pushOps(auth: DeviceAuth, ops: readonly EncryptedOp[]): Promise<{ readonly head: number }>;
  pullOps(
    auth: DeviceAuth,
    query: { readonly since: number; readonly apps: readonly SyncAppId[]; readonly limit?: number },
  ): Promise<PullPage>;

  putSnapshot(auth: DeviceAuth, snapshot: EncryptedSnapshot): Promise<void>;
  fetchSnapshots(auth: DeviceAuth): Promise<readonly EncryptedSnapshot[]>;

  openPairing(auth: DeviceAuth, pairing: { readonly pairingId: string; readonly expiresAt: number }): Promise<void>;
  /** From the joining device, which has no credentials yet. First answer wins. */
  answerPairing(pairingId: string, response: PairingResponse): Promise<void>;
  fetchPairingResponse(auth: DeviceAuth, pairingId: string): Promise<PairingResponse | null>;
  approvePairing(auth: DeviceAuth, pairingId: string, approval: PairingApproval): Promise<void>;
  fetchPairingApproval(pairingId: string): Promise<PairingApproval | null>;
  closePairing(auth: DeviceAuth, pairingId: string): Promise<void>;

  /** Stores the encrypted backup under an Efektif Account. */
  putAccountBackup?(auth: DeviceAuth, accessToken: string, backup: EncryptedAccountBackup): Promise<void>;
  fetchAccountBackup?(accessToken: string): Promise<EncryptedAccountBackup | null>;
}

// --- Wire validation, used on both sides -----------------------------------

const deviceShape = {
  deviceId: isString,
  signingKey: isString,
  agreementKey: isString,
  access: literal("full", "scoped"),
  apps: arrayOf(isSyncAppId),
  name: isSealedBox,
  cert: isDeviceCert,
};
export const isDeviceRecord = shape<DeviceRecord>(deviceShape);
export const isListedDevice = shape<ListedDevice>({
  ...deviceShape,
  createdAt: isCount,
  revokedAt: nullable(isCount),
});

const opShape = {
  opId: isString,
  deviceId: isString,
  appId: isString,
  recordId: isString,
  epoch: isCount,
  box: isSealedBox,
};
export const isEncryptedOp = shape<EncryptedOp>(opShape);
export const isPullPage = shape<PullPage>({
  ops: arrayOf(shape<SequencedOp>({ ...opShape, seq: isCount })),
  cursor: isCount,
  head: isCount,
  hasMore: literal(true, false),
  epoch: isCount,
});
export const isEncryptedSnapshot = shape<EncryptedSnapshot>({
  appId: isString,
  epoch: isCount,
  cursor: isCount,
  box: isSealedBox,
});
export const isVaultCreation = shape<VaultCreation>({
  recoveryVerifier: isString,
  recoveryRoot: isSealedBox,
  device: isDeviceRecord,
});
export const isRecoveryData = shape<RecoveryData>({
  epoch: isCount,
  root: isSealedBox,
  grants: arrayOf(isWrappedGrant),
});
export const isKeyRotation = shape<KeyRotation>({
  rotationId: isString,
  epoch: isCount,
  revoke: arrayOf(isString),
  devices: arrayOf(
    shape<RotatedDevice>({ deviceId: isString, name: isSealedBox, cert: isDeviceCert, grant: isWrappedGrant }),
  ),
  recoveryGrant: isWrappedGrant,
});
