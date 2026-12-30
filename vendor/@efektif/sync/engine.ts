import { isSyncAppId, normalizeApps, SYNC_APPS, type SyncAppId } from "./apps.ts";
import { fromBase64Url, randomBytes, randomId, toBase64Url, toHex, utf8, type Bytes } from "./bytes.ts";
import { compareHlc, createHlc, isHlc, receiveHlc, tickHlc, type Hlc } from "./conflict/hlc.ts";
import {
  buildDelta,
  detachChange,
  isRecordType,
  resolverFor,
  type RecordStates,
  type RecordType,
  type RecordViews,
  type SyncChange,
} from "./conflict/records.ts";
import {
  createEncryptedAccountBackup,
  restoreFromEncryptedAccountBackup,
  type BackupSecret,
  type EncryptedAccountBackup,
} from "./crypto/account-backup.ts";
import { importAesKey, openText, sealJson, type SealedBox } from "./crypto/aead.ts";
import {
  appKeyFrom,
  certifyDevice,
  chainKeyFrom,
  grantFor,
  isKeyGrant,
  memberKeyFrom,
  openRecoveryRoot,
  sealRecoveryRoot,
  unwrapGrant,
  verifyDeviceCert,
  wrapGrant,
  type Access,
  type CertifiedDevice,
  type KeyGrant,
} from "./crypto/grants.ts";
import {
  createAppCrypto,
  deriveRecoveryKeys,
  exportPrivateJwk,
  exportPublicKey,
  generateAgreementKeyPair,
  generateSigningKeyPair,
  generateVaultKey,
  hkdf,
  importPrivateJwk,
  recoveryVerifier,
  type AppCrypto,
} from "./crypto/keys.ts";
import { generateRecoverySecret, mnemonicToSecret, secretToMnemonic } from "./crypto/mnemonic.ts";
import {
  acceptPairingInvite,
  approvePairing,
  completePairing,
  createPairingInvite,
  decodePairingInvite,
  openPairingResponse,
  type PairingApproval,
  type PairingSession,
  type PendingInvite,
} from "./crypto/pairing.ts";
import { SyncError, type SyncErrorCode } from "./errors.ts";
import {
  arrayOf,
  isBoolean,
  isCount,
  isJson,
  isObject,
  isString,
  literal,
  nullable,
  parseJson,
  shape,
} from "./json.ts";
import type { StorageWrite, SyncStorage } from "./storage/types.ts";
import type {
  DeviceAuth,
  DeviceRecord,
  EncryptedOp,
  EncryptedSnapshot,
  ListedDevice,
  RotatedDevice,
  SequencedOp,
  SyncTransport,
} from "./transport/types.ts";

const PUSH_BATCH = 100;
const PULL_LIMIT = 500;
/** Encrypted characters per push, safely under the relay's body limit. */
const PUSH_BOX_LIMIT = 3 * 1024 * 1024;
const MAX_CONFLICT_RETRIES = 3;
const MAX_NAME_LENGTH = 100;
/** Longer `setTimeout` delays fire at once. */
const MAX_TIMER_MS = 2_147_483_647;

// --- Public types ----------------------------------------------------------

export type AccountInfo = {
  readonly accountId: string;
  readonly email?: string;
  /** With it, the backup is uploaded through the relay. Never stored. */
  readonly accessToken?: string;
};

export type LinkedAccount = { readonly accountId: string; readonly email: string | null };

export type SyncStatus = "uninitialized" | "ready" | "revoked";

export type SyncState = {
  readonly status: SyncStatus;
  readonly syncing: boolean;
  readonly vaultId: string | null;
  readonly deviceId: string | null;
  readonly deviceName: string | null;
  readonly access: Access | null;
  readonly apps: readonly SyncAppId[];
  readonly epoch: number;
  readonly cursor: number;
  readonly pendingChanges: number;
  readonly lastSyncedAt: number | null;
  readonly lastError: SyncErrorCode | null;
  readonly account: LinkedAccount | null;
};

export type RecordRef = { readonly appId: SyncAppId; readonly type: RecordType; readonly recordId: string };

export type SyncEvent =
  | { readonly type: "state"; readonly state: SyncState }
  | { readonly type: "records"; readonly origin: "local" | "remote"; readonly records: readonly RecordRef[] };

export type SyncedDevice = {
  readonly deviceId: string;
  /** `null` when it cannot be decrypted, e.g. a device revoked in an older epoch. */
  readonly name: string | null;
  readonly access: Access;
  readonly apps: readonly SyncAppId[];
  readonly current: boolean;
  readonly createdAt: number;
  readonly revokedAt: number | null;
  /** Whether a vault member vouched for it. `null` when this device cannot check. */
  readonly verified: boolean | null;
};

export type PairingOffer = {
  readonly pairingId: string;
  /** Show as a QR code. Contains no vault data. */
  readonly qrPayload: string;
  readonly expiresAt: number;
  readonly access: Access;
  readonly apps: readonly SyncAppId[];
};
export type PairingRequest = { readonly pairingId: string; readonly deviceName: string; readonly sas: string };
export type PairingJoin = { readonly pairingId: string; readonly sas: string };

export type WaitOptions = {
  readonly pollIntervalMs?: number;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
};

export type SyncDiagnostics = {
  readonly version: 1;
  readonly status: SyncStatus;
  /** Short hash, enough to tell whether two devices share a vault. */
  readonly vaultFingerprint: string | null;
  readonly access: Access | null;
  readonly apps: readonly SyncAppId[];
  readonly epoch: number;
  readonly cursor: number;
  readonly pendingChanges: number;
  readonly recordCounts: Readonly<Record<string, number>>;
  readonly rejectedOps: number;
  readonly lastSyncedAt: number | null;
  readonly lastError: SyncErrorCode | null;
  readonly accountLinked: boolean;
};

/** Device-local persistence and relay connection for one engine. */
export type SyncEngineOptions = {
  /** Relay client used to exchange encrypted records. */
  readonly transport: SyncTransport;
  /** Dedicated store for this device. Open only one engine per store. */
  readonly storage: SyncStorage;
  /** Clock returning milliseconds since the Unix epoch. */
  readonly now?: () => number;
  /**
   * Gets what a `subscribe` listener threw. Without it only a fixed message is
   * logged, since a thrown value may carry synced data.
   */
  readonly onListenerError?: (error: unknown) => void;
};

// --- Stored shapes ---------------------------------------------------------

type VaultData = {
  readonly vaultId: string;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly access: Access;
  readonly apps: readonly SyncAppId[];
  /** Epoch 1 up to the current one, without gaps. */
  readonly grants: readonly KeyGrant[];
  readonly signingKey: JsonWebKey;
  readonly agreementKey: JsonWebKey;
  readonly recoveryPublicKey: string | null;
  readonly account: LinkedAccount | null;
};
const isVaultData = shape<VaultData>({
  vaultId: isString,
  deviceId: isString,
  deviceName: isString,
  access: literal("full", "scoped"),
  apps: arrayOf(isSyncAppId),
  grants: arrayOf(isKeyGrant),
  signingKey: isObject,
  agreementKey: isObject,
  recoveryPublicKey: nullable(isString),
  account: nullable(shape<LinkedAccount>({ accountId: isString, email: nullable(isString) })),
});

type Meta = {
  readonly clock: Hlc;
  readonly cursor: number;
  readonly bootstrapped: boolean;
  readonly outboxSeq: number;
  readonly rejectedOps: number;
  readonly lastSyncedAt: number | null;
  readonly revoked: boolean;
};
const isMeta = shape<Meta>({
  clock: isHlc,
  cursor: isCount,
  bootstrapped: isBoolean,
  outboxSeq: isCount,
  rejectedOps: isCount,
  lastSyncedAt: nullable(isCount),
  revoked: isBoolean,
});

type StoredRecord = RecordRef & { readonly state: RecordStates[RecordType] };
const isStoredRecordBase = shape<RecordRef & { state: unknown }>({
  appId: isSyncAppId,
  type: isRecordType,
  recordId: isString,
  state: isJson,
});
const isStoredRecord = (value: unknown): value is StoredRecord =>
  isStoredRecordBase(value) && resolverFor(value.type).is(value.state);

/** What an operation carries once decrypted: a record whose state is just the change. */
type OpPayload = { readonly hlc: Hlc; readonly record: StoredRecord };
const isOpPayload = shape<OpPayload>({ hlc: isHlc, record: isStoredRecord });

type SnapshotPayload = { readonly clock: Hlc; readonly records: readonly StoredRecord[] };
const isSnapshotPayload = shape<SnapshotPayload>({ clock: isHlc, records: arrayOf(isStoredRecord) });

type OutboxEntry = OpPayload & { readonly opId: string };
const isOutboxEntry = shape<OutboxEntry>({ opId: isString, hlc: isHlc, record: isStoredRecord });

/** Keys in usable form, rebuilt from `VaultData`. */
type Session = {
  readonly auth: DeviceAuth;
  readonly agreementPrivate: CryptoKey;
  readonly appCrypto: Map<string, Promise<AppCrypto>>;
};

type NewIdentity = {
  readonly deviceId: string;
  readonly deviceName: string;
  readonly signing: CryptoKeyPair;
  readonly agreement: CryptoKeyPair;
  readonly signingPublic: string;
  readonly agreementPublic: string;
};

const VAULT_KEY = "vault";
const META_KEY = "meta";
const recordKey = (ref: RecordRef) => `record:${ref.appId}:${ref.type}:${ref.recordId}`;
const outboxKey = (seq: number) => `outbox:${String(seq).padStart(12, "0")}`;

/** Runs tasks one at a time, in order. */
class Mutex {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(task);
    this.#tail = result.catch(() => undefined);
    return result;
  }
}

/**
 * One device's view of a vault. Works offline: changes apply locally at once
 * and wait in an outbox until `sync()`.
 */
export class SyncEngine {
  readonly #transport: SyncTransport;
  readonly #storage: SyncStorage;
  readonly #now: () => number;
  readonly #onListenerError: SyncEngineOptions["onListenerError"];

  /** Guards local state. Held only for storage writes, never during network calls. */
  readonly #local = new Mutex();
  /** Serializes everything that talks to the relay about keys or data. */
  readonly #remote = new Mutex();

  #vault: VaultData | null = null;
  #session: Session | null = null;
  #meta: Meta;
  readonly #records = new Map<string, StoredRecord>();
  readonly #outbox = new Map<string, OutboxEntry>();
  /**
   * In memory only. On disk it would let a revoked device read its way back in
   * through the recovery path.
   */
  #recoverySecret: Bytes | null = null;

  readonly #invites = new Map<
    string,
    {
      pending: PendingInvite;
      offer: PairingOffer;
      answer: ReturnType<typeof openPairingResponse> | null;
      /** Kept for retries: the relay only accepts the very same approval twice. */
      approval: PairingApproval | null;
    }
  >();
  readonly #joins = new Map<string, { session: PairingSession; identity: NewIdentity }>();

  readonly #listeners = new Set<(event: SyncEvent) => void>();
  #syncing: Promise<SyncResult> | null = null;
  #lastError: SyncErrorCode | null = null;
  #state: SyncState | null = null;

  private constructor(options: SyncEngineOptions) {
    this.#transport = options.transport;
    this.#storage = options.storage;
    this.#now = options.now ?? Date.now;
    this.#onListenerError = options.onListenerError;
    this.#meta = this.#freshMeta("uninitialized");
  }

  /**
   * Load the device state before creating or joining a vault.
   * @param options - Dedicated storage and a transport for the selected relay.
   * @example
   * const engine = await SyncEngine.open({
   *   storage: new MemorySyncStorage(), transport: new InMemoryRelayTransport()
   * });
   */
  static async open(options: SyncEngineOptions): Promise<SyncEngine> {
    const engine = new SyncEngine(options);
    await engine.#load();
    return engine;
  }

  // --- Reading -------------------------------------------------------------

  /** Same object until something changes, so it fits `useSyncExternalStore`. */
  getState(): SyncState {
    this.#state ??= {
      status: this.#status(),
      syncing: this.#syncing !== null,
      vaultId: this.#vault?.vaultId ?? null,
      deviceId: this.#vault?.deviceId ?? null,
      deviceName: this.#vault?.deviceName ?? null,
      access: this.#vault?.access ?? null,
      apps: [...(this.#vault?.apps ?? [])],
      epoch: this.#vault === null ? 0 : currentGrant(this.#vault).epoch,
      cursor: this.#meta.cursor,
      pendingChanges: this.#outbox.size,
      lastSyncedAt: this.#meta.lastSyncedAt,
      lastError: this.#lastError,
      account: this.#vault?.account == null ? null : { ...this.#vault.account },
    };
    return this.#state;
  }

  getRecord<T extends RecordType>(appId: SyncAppId, type: T, recordId: string): RecordViews[T] | null {
    const stored = this.#records.get(recordKey({ appId, type, recordId }));
    return stored === undefined ? null : resolverFor(type).read(stored.state as RecordStates[T]);
  }

  listRecords(appId: SyncAppId): RecordRef[] {
    return [...this.#records.values()]
      .filter((record) => record.appId === appId)
      .map(({ type, recordId }) => ({ appId, type, recordId }));
  }

  subscribe(listener: (event: SyncEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** For support: counts and codes only, no names, ids, keys or content. */
  async exportDiagnostics(): Promise<SyncDiagnostics> {
    const recordCounts: Record<string, number> = {};
    for (const { appId, type } of this.#records.values()) {
      const key = `${appId}/${type}`;
      recordCounts[key] = (recordCounts[key] ?? 0) + 1;
    }
    const { status, access, apps, epoch, cursor, pendingChanges, lastSyncedAt, lastError, account } = this.getState();
    const vaultId = this.#vault?.vaultId;
    return {
      version: 1,
      status,
      vaultFingerprint:
        vaultId === undefined ? null : toHex(await hkdf(utf8(vaultId), "diagnostics", { length: 4 })),
      access,
      apps,
      epoch,
      cursor,
      pendingChanges,
      recordCounts,
      rejectedOps: this.#meta.rejectedOps,
      lastSyncedAt,
      lastError,
      accountLinked: account !== null,
    };
  }

  // --- Joining a vault -----------------------------------------------------

  /** The phrase is returned once and never stored: have the person write it down. */
  createVault(
    deviceName: string,
    apps: readonly SyncAppId[] = SYNC_APPS,
  ): Promise<{ readonly recoveryPhrase: string; readonly vaultId: string; readonly deviceId: string }> {
    return this.#remote.run(async () => {
      this.#requireEmpty();
      const activeApps = normalizeApps(apps);
      const recoverySecret = generateRecoverySecret();
      const recovery = await deriveRecoveryKeys(recoverySecret);
      const identity = await createIdentity(deviceName);
      const vaultKey = generateVaultKey();
      const grant = await grantFor("full", activeApps, vaultKey, 1);
      const recoveryPair = await generateAgreementKeyPair();
      const recoveryPublicKey = await exportPublicKey(recoveryPair.publicKey);

      await this.#transport.createVault(authOf(recovery.vaultId, identity), {
        recoveryVerifier: await recoveryVerifier(recovery.recoveryAuthKey),
        recoveryRoot: await sealRecoveryRoot(recovery.recoveryWrappingKey, recovery.vaultId, {
          vaultKey: toBase64Url(vaultKey),
          privateKey: await exportPrivateJwk(recoveryPair.privateKey),
          publicKey: recoveryPublicKey,
        }),
        device: await deviceRecord(recovery.vaultId, grant, identity, "full", activeApps),
      });
      await this.#adopt(identity, {
        vaultId: recovery.vaultId,
        access: "full",
        apps: activeApps,
        grants: [grant],
        recoveryPublicKey,
      });
      this.#recoverySecret = recoverySecret;
      return {
        recoveryPhrase: await secretToMnemonic(recoverySecret),
        vaultId: recovery.vaultId,
        deviceId: identity.deviceId,
      };
    });
  }

  async restoreFromPhrase(
    phrase: string,
    deviceName: string,
    apps: readonly SyncAppId[] = SYNC_APPS,
  ): Promise<SyncState> {
    return this.#restore(await mnemonicToSecret(phrase), deviceName, apps, null);
  }

  /** `envelope` comes from Efektif Auth, or from `transport.fetchAccountBackup`. */
  async restoreFromAccountBackup(
    envelope: EncryptedAccountBackup,
    backupSecret: BackupSecret,
    deviceName: string,
    options: { readonly apps?: readonly SyncAppId[]; readonly account?: AccountInfo } = {},
  ): Promise<SyncState> {
    const secret = await restoreFromEncryptedAccountBackup(envelope, backupSecret);
    const account = options.account === undefined ? null : linkedAccount(options.account);
    return this.#restore(secret, deviceName, options.apps ?? SYNC_APPS, account);
  }

  #restore(
    recoverySecret: Bytes,
    deviceName: string,
    apps: readonly SyncAppId[],
    account: LinkedAccount | null,
  ): Promise<SyncState> {
    return this.#remote.run(async () => {
      this.#requireEmpty();
      const activeApps = normalizeApps(apps);
      const { vaultId, recoveryWrappingKey, recoveryAuthKey } = await deriveRecoveryKeys(recoverySecret);
      const identity = await createIdentity(deviceName);
      for (let attempt = 1; ; attempt += 1) {
        const data = await this.#transport.fetchRecovery(vaultId, recoveryAuthKey);
        const root = await openRecoveryRoot(recoveryWrappingKey, vaultId, data.root);
        const recoveryPrivate = await importPrivateJwk(root.privateKey, "agreement");
        const grants: KeyGrant[] = [{ access: "full", epoch: 1, vaultKey: root.vaultKey }];
        for (const wrapped of data.grants) {
          grants.push(await nextGrant(grants, wrapped, recoveryPrivate, vaultId, "recovery"));
        }
        const grant = lastOf(grants);
        if (grant.epoch !== data.epoch) throw new SyncError("missing_key", "The relay is missing recovery data.");
        try {
          await this.#transport.registerDevice(
            authOf(vaultId, identity),
            await deviceRecord(vaultId, grant, identity, "full", activeApps),
            recoveryAuthKey,
          );
        } catch (error) {
          // Another device rotated keys in between: read the recovery data again.
          if (hasCode(error, "stale_epoch") && attempt < MAX_CONFLICT_RETRIES) continue;
          throw error;
        }
        await this.#adopt(identity, {
          vaultId,
          access: "full",
          apps: activeApps,
          grants,
          recoveryPublicKey: root.publicKey,
          account,
        });
        this.#recoverySecret = recoverySecret;
        return this.getState();
      }
    });
  }

  // --- QR pairing ----------------------------------------------------------

  /**
   * Without `apps` the new device becomes a full member that can add and revoke
   * devices. With `apps` it only ever receives those apps' keys.
   */
  async createPairingInvite(
    apps?: readonly SyncAppId[],
    options: { readonly ttlMs?: number } = {},
  ): Promise<PairingOffer> {
    const { vault, auth } = this.#requireFull();
    const access: Access = apps === undefined ? "full" : "scoped";
    const offeredApps = apps === undefined ? vault.apps : normalizeApps(apps);
    const pending = await createPairingInvite({
      relayUrl: this.#transport.relayUrl,
      now: this.#now(),
      ...options,
    });
    const { pairingId, expiresAt } = pending.invite;
    await this.#transport.openPairing(auth, { pairingId, expiresAt });
    const offer = { pairingId, qrPayload: pending.payload, expiresAt, access, apps: offeredApps };
    this.#invites.set(pairingId, { pending, offer, answer: null, approval: null });
    return { ...offer, apps: [...offer.apps] };
  }

  /** `null` until the other device has scanned the code. */
  async getPairingRequest(pairingId: string): Promise<PairingRequest | null> {
    const invite = this.#invites.get(pairingId);
    if (invite === undefined) throw new SyncError("invalid_pairing", "Unknown or finished pairing.");
    if (invite.answer === null) {
      const response = await this.#transport.fetchPairingResponse(this.#require().auth, pairingId);
      if (response === null) {
        if (this.#now() < invite.offer.expiresAt) return null;
        this.#invites.delete(pairingId);
        throw new SyncError("pairing_expired", "This code has expired. Create a new one.");
      }
      // The relay already refused late answers; `now` only matters before the scan.
      const now = Math.min(this.#now(), invite.offer.expiresAt - 1);
      invite.answer ??= openPairingResponse(invite.pending, response, now);
    }
    const { session, device } = await invite.answer;
    return { pairingId, deviceName: device.deviceName.slice(0, MAX_NAME_LENGTH), sas: session.sas };
  }

  async waitForPairingRequest(pairingId: string, options: WaitOptions = {}): Promise<PairingRequest> {
    return this.#poll(() => this.getPairingRequest(pairingId), options);
  }

  /** Call only after the person confirmed that both devices show the same six digits. */
  approvePairing(request: Pick<PairingRequest, "pairingId" | "sas">): Promise<void> {
    return this.#remote.run(async () => {
      const invite = this.#invites.get(request.pairingId);
      const answer = await invite?.answer;
      if (invite === undefined || answer == null || answer.session.sas !== request.sas) {
        throw new SyncError("invalid_pairing", "Unknown or finished pairing.");
      }
      const { offer } = invite;
      const { device, session } = answer;
      // A cached approval means the device is registered and only the delivery is in doubt.
      if (invite.approval === null) {
        await this.#withFreshKeys(async () => {
          const { vault, auth, grant } = this.#requireFull();
          const vaultKey = fromBase64Url(grant.vaultKey);
          const certified: CertifiedDevice = { ...device, access: offer.access, apps: offer.apps };
          await this.#transport.registerDevice(auth, {
            deviceId: device.deviceId,
            signingKey: device.signingKey,
            agreementKey: device.agreementKey,
            access: offer.access,
            apps: offer.apps,
            name: await sealName(vault.vaultId, grant, device.deviceId, device.deviceName.slice(0, MAX_NAME_LENGTH)),
            cert: await certifyDevice(vaultKey, grant.epoch, vault.vaultId, certified),
          });
          invite.approval = await approvePairing(session, {
            vaultId: vault.vaultId,
            deviceId: device.deviceId,
            access: offer.access,
            apps: offer.apps,
            grants: await Promise.all(
              fullGrants(vault).map((item) =>
                grantFor(offer.access, offer.apps, fromBase64Url(item.vaultKey), item.epoch),
              ),
            ),
            recoveryPublicKey: offer.access === "full" ? vault.recoveryPublicKey : null,
          });
        });
      }
      const { approval } = invite;
      if (approval === null) throw new SyncError("invalid_pairing", "Unknown or finished pairing.");
      await this.#transport.approvePairing(this.#requireFull().auth, request.pairingId, approval);
      this.#invites.delete(request.pairingId);
    });
  }

  /** The codes differ, or the person changed their mind. */
  async rejectPairing(pairingId: string): Promise<void> {
    this.#invites.delete(pairingId);
    await this.#transport.closePairing(this.#require().auth, pairingId);
  }

  /** New device, after scanning. Show `sas` and then call `completePairing`. */
  async joinPairingInvite(qrPayload: string, deviceName: string): Promise<PairingJoin> {
    this.#requireEmpty();
    const invite = decodePairingInvite(qrPayload);
    // A code must not be able to point this device at some other server.
    if (invite.relayUrl !== this.#transport.relayUrl) {
      throw new SyncError("relay_mismatch", "This code belongs to a different sync server.");
    }
    const identity = await createIdentity(deviceName);
    const { response, session } = await acceptPairingInvite(
      invite,
      {
        deviceId: identity.deviceId,
        deviceName: identity.deviceName,
        signingKey: identity.signingPublic,
        agreementKey: identity.agreementPublic,
      },
      this.#now(),
    );
    await this.#transport.answerPairing(invite.pairingId, response);
    this.#joins.set(invite.pairingId, { session, identity });
    return { pairingId: invite.pairingId, sas: session.sas };
  }

  /** Waits for the other device's approval, then joins. Call `sync()` next. */
  async completePairing(join: Pick<PairingJoin, "pairingId">, options: WaitOptions = {}): Promise<SyncState> {
    const pending = this.#joins.get(join.pairingId);
    if (pending === undefined) throw new SyncError("invalid_pairing", "Unknown or finished pairing.");
    const approval = await this.#poll(() => this.#transport.fetchPairingApproval(join.pairingId), options);
    return this.#remote.run(async () => {
      this.#requireEmpty();
      const { session, identity } = pending;
      const grant = await completePairing(session, approval);
      const consistent =
        grant.deviceId === identity.deviceId &&
        grant.grants.length > 0 &&
        grant.grants.every((item, index) => item.access === grant.access && item.epoch === index + 1);
      if (!consistent) throw new SyncError("invalid_pairing", "Malformed pairing message.");
      await this.#adopt(identity, { ...grant, apps: normalizeApps(grant.apps) });
      this.#joins.delete(join.pairingId);
      return this.getState();
    });
  }

  // --- Account upgrade -----------------------------------------------------

  /**
   * Stores the recovery secret, encrypted, with an account. Vault, keys and
   * data stay as they are. Needs the phrase unless it was created or typed in
   * since the engine opened. When `uploaded` is false, save `backup` on Efektif
   * Auth yourself.
   */
  linkAccount(
    account: AccountInfo,
    backupSecret: BackupSecret,
    options: { readonly recoveryPhrase?: string } = {},
  ): Promise<{ readonly backup: EncryptedAccountBackup; readonly uploaded: boolean }> {
    return this.#remote.run(async () => {
      const { vault, auth } = this.#requireFull();
      const secret =
        options.recoveryPhrase === undefined ? this.#recoverySecret : await mnemonicToSecret(options.recoveryPhrase);
      if (secret === null) {
        throw new SyncError("recovery_phrase_required", "Enter the recovery phrase to link an account.");
      }
      const backup = await createEncryptedAccountBackup(secret, backupSecret);
      if (backup.vaultId !== vault.vaultId) {
        throw new SyncError("invalid_mnemonic", "That recovery phrase belongs to another vault.");
      }
      let uploaded = false;
      if (account.accessToken !== undefined && this.#transport.putAccountBackup !== undefined) {
        await this.#transport.putAccountBackup(auth, account.accessToken, backup);
        uploaded = true;
      }
      await this.#local.run(() => this.#commit({ vault: { ...this.#require().vault, account: linkedAccount(account) } }));
      this.#emitState();
      return { backup, uploaded };
    });
  }

  // --- Devices -------------------------------------------------------------

  async listDevices(): Promise<SyncedDevice[]> {
    const { devices } = await this.#remote.run(() => this.#listAtCurrentEpoch());
    const { vault, grant } = this.#require();
    return Promise.all(
      devices.map(async (device) => ({
        deviceId: device.deviceId,
        name: await openName(vault, device),
        access: device.access,
        apps: device.apps,
        current: device.deviceId === vault.deviceId,
        createdAt: device.createdAt,
        revokedAt: device.revokedAt,
        verified: grant.access === "full" ? await isCertified(vault.vaultId, grant, device) : null,
      })),
    );
  }

  /**
   * Cuts a device off and moves the vault to a new key. The device keeps what
   * it already downloaded. If it may also know the recovery phrase, revoking is
   * not enough: create a new vault.
   */
  revokeDevice(deviceId: string): Promise<{ readonly epoch: number; readonly revoked: readonly string[] }> {
    return this.#remote.run(async () => {
      if (deviceId === this.#requireFull().vault.deviceId) {
        throw new SyncError("invalid_input", "Revoke this device from another one.");
      }
      const result = await this.#withFreshKeys(() => this.#rotateWithout(deviceId));
      await this.#refreshKeys();
      this.#emitState();
      return result;
    });
  }

  async #rotateWithout(deviceId: string): Promise<{ epoch: number; revoked: string[] }> {
    const listed = await this.#listAtCurrentEpoch();
    const { vault, auth, grant } = this.#requireFull();
    const active = listed.devices.filter((device) => device.revokedAt === null);
    if (!active.some((device) => device.deviceId === deviceId)) {
      throw new SyncError("not_found", "That device is not part of this vault.");
    }
    if (vault.recoveryPublicKey === null) throw new SyncError("missing_key", "The recovery key is missing.");

    const epoch = grant.epoch + 1;
    const vaultKey = generateVaultKey();
    const newGrant = await grantFor("full", vault.apps, vaultKey, epoch);
    const devices: RotatedDevice[] = [];
    const revoked = [deviceId];
    for (const device of active) {
      if (device.deviceId === deviceId) continue;
      // A device no member vouched for was slipped in by the relay: never give it the new key.
      if (!(await isCertified(vault.vaultId, grant, device))) {
        revoked.push(device.deviceId);
        continue;
      }
      const previous = await grantFor(device.access, device.apps, fromBase64Url(grant.vaultKey), grant.epoch);
      devices.push({
        deviceId: device.deviceId,
        name: await sealName(vault.vaultId, newGrant, device.deviceId, (await openName(vault, device)) ?? "?"),
        cert: await certifyDevice(vaultKey, epoch, vault.vaultId, device),
        grant: await wrapGrant(await grantFor(device.access, device.apps, vaultKey, epoch), device.agreementKey, {
          vaultId: vault.vaultId,
          recipient: `device:${device.deviceId}`,
          chainKey: await chainKeyFrom(previous),
        }),
      });
    }
    await this.#transport.revokeDevices(auth, {
      rotationId: randomId(),
      epoch,
      revoke: revoked,
      devices,
      recoveryGrant: await wrapGrant(newGrant, vault.recoveryPublicKey, {
        vaultId: vault.vaultId,
        recipient: "recovery",
        chainKey: await chainKeyFrom(grant),
      }),
    });
    return { epoch, revoked };
  }

  async #listAtCurrentEpoch(): Promise<{ devices: readonly ListedDevice[] }> {
    const listed = await this.#transport.listDevices(this.#require().auth);
    await this.#ensureEpoch(listed.epoch);
    return listed;
  }

  // --- Changes and sync ----------------------------------------------------

  /** Applies a change locally and queues it. Returns `null` when nothing changed. */
  async enqueueChange(input: SyncChange): Promise<string | null> {
    const change = detachChange(input);
    return this.#local.run(async () => {
      const { vault } = this.#require();
      if (!vault.apps.includes(change.appId)) {
        throw new SyncError("insufficient_access", "This device does not sync that app.");
      }
      if (change.recordId === "") throw new SyncError("invalid_input", "A change needs a record id.");
      const ref: RecordRef = { appId: change.appId, type: change.type, recordId: change.recordId };
      const resolver = resolverFor<RecordType>(change.type);
      const current = this.#records.get(recordKey(ref))?.state ?? resolver.empty();
      const clock = tickHlc(this.#meta.clock, this.#now());
      const delta = buildDelta(change, current, clock);
      if (delta === null) return null;
      const opId = randomId();
      const entry: OutboxEntry = { opId, hlc: clock, record: { ...ref, state: delta } };
      const outboxSeq = this.#meta.outboxSeq + 1;
      await this.#commit({
        meta: { ...this.#meta, clock, outboxSeq },
        records: [{ ...ref, state: resolver.merge(current, delta) }],
        outboxAdd: [[outboxKey(outboxSeq), entry]],
      });
      this.#emit({ type: "records", origin: "local", records: [ref] });
      this.#emitState();
      return opId;
    });
  }

  /** Pushes queued changes, then pulls and merges remote ones. Concurrent calls share one run. */
  sync(): Promise<SyncResult> {
    if (this.#syncing !== null) return this.#syncing;
    const run = this.#remote
      .run(() => this.#syncOnce())
      .then(
        (result) => {
          this.#lastError = null;
          return result;
        },
        async (error: unknown) => {
          this.#lastError = error instanceof SyncError ? error.code : "relay_error";
          if (hasCode(error, "device_revoked") && this.#vault !== null) {
            this.#recoverySecret = null;
            await this.#local.run(() => this.#commit({ meta: { ...this.#meta, revoked: true } }));
          }
          throw error;
        },
      )
      .finally(() => {
        this.#syncing = null;
        this.#emitState();
      });
    this.#syncing = run;
    this.#emitState();
    return run;
  }

  async #syncOnce(): Promise<SyncResult> {
    this.#require();
    if (!this.#meta.bootstrapped) await this.#bootstrap();
    let pushed = 0;
    let pulled = 0;
    // Changes made while pulling go out in the same run, within reason.
    for (let round = 0; round === 0 || (round < 3 && this.#outbox.size > 0); round += 1) {
      pushed += await this.#withFreshKeys(() => this.#push());
      pulled += await this.#pull();
    }
    await this.#local.run(() =>
      this.#commit({ meta: { ...this.#meta, lastSyncedAt: Math.floor(this.#now()), revoked: false } }),
    );
    return { pushed, pulled, cursor: this.#meta.cursor };
  }

  /**
   * Uploads this device's merged state of an app so new devices start from it
   * instead of replaying every operation.
   */
  async uploadSnapshot(appId: SyncAppId): Promise<void> {
    if (!this.#require().vault.apps.includes(appId)) {
      throw new SyncError("insufficient_access", "This device does not sync that app.");
    }
    await this.sync();
    await this.#remote.run(() =>
      this.#withFreshKeys(async () => {
        const { vault, auth, grant } = this.#require();
        // Read together, without an await: the state covers at least this cursor.
        const { cursor, clock } = this.#meta;
        const records = [...this.#records.values()].filter((record) => record.appId === appId);
        const { content } = await this.#appCrypto(grant, appId);
        const context = snapshotContext(vault.vaultId, appId, grant.epoch, cursor);
        const snapshot: SnapshotPayload = { clock, records };
        const box = await sealJson(content, snapshot, context);
        await this.#transport.putSnapshot(auth, { appId, epoch: grant.epoch, cursor, box });
      }),
    );
  }

  /** Erases keys and data from this device. The vault itself and other devices are untouched. */
  reset(): Promise<void> {
    return this.#remote.run(() =>
      this.#local.run(async () => {
        await this.#storage.clear();
        this.#vault = null;
        this.#session = null;
        this.#recoverySecret = null;
        this.#records.clear();
        this.#outbox.clear();
        this.#invites.clear();
        this.#joins.clear();
        this.#lastError = null;
        this.#meta = this.#freshMeta("uninitialized");
        this.#emitState();
      }),
    );
  }

  async #push(): Promise<number> {
    let pushed = 0;
    while (this.#outbox.size > 0) {
      const { vault, auth, grant } = this.#require();
      const batch = [...this.#outbox].slice(0, PUSH_BATCH);
      const ops = await Promise.all(
        batch.map(async ([, { opId, hlc, record }]): Promise<EncryptedOp> => {
          const crypto = await this.#appCrypto(grant, record.appId);
          const op = {
            opId,
            deviceId: vault.deviceId,
            appId: record.appId,
            recordId: await crypto.blindRecordId(record.type, record.recordId),
            epoch: grant.epoch,
          };
          const payload: OpPayload = { hlc, record };
          return { ...op, box: await sealJson(crypto.content, payload, opContext(vault.vaultId, op)) };
        }),
      );
      let size = 0;
      const fits = ops.filter((op) => (size += JSON.stringify(op.box).length) <= PUSH_BOX_LIMIT).length;
      const count = Math.max(1, fits);
      await this.#transport.pushOps(auth, ops.slice(0, count));
      await this.#local.run(() => this.#commit({ outboxRemove: batch.slice(0, count).map(([key]) => key) }));
      pushed += count;
    }
    return pushed;
  }

  async #pull(): Promise<number> {
    let pulled = 0;
    for (;;) {
      const page = await this.#fetchPage(this.#meta.cursor, this.#require().vault.apps);
      await this.#applyRemote(page.payloads, { cursor: page.cursor, rejected: page.rejected });
      pulled += page.payloads.length;
      if (!page.hasMore) return pulled;
    }
  }

  async #fetchPage(
    since: number,
    apps: readonly SyncAppId[],
  ): Promise<{ payloads: OpPayload[]; rejected: number; cursor: number; hasMore: boolean }> {
    const page = await this.#transport.pullOps(this.#require().auth, { since, apps, limit: PULL_LIMIT });
    if (page.head < since || page.cursor < since) {
      throw new SyncError("relay_rollback", "The sync server lost data it had before.");
    }
    if (page.hasMore && page.cursor === since) {
      throw new SyncError("relay_error", "The relay sent an unexpected answer.");
    }
    await this.#ensureEpoch(page.epoch);
    const opened = await Promise.all(page.ops.map((op) => this.#openOp(op)));
    const payloads = opened.filter((payload) => payload !== null);
    return { payloads, rejected: opened.length - payloads.length, cursor: page.cursor, hasMore: page.hasMore };
  }

  /** `null` for an operation that is forged, altered or malformed: one bad one must not block the rest. */
  async #openOp(op: SequencedOp): Promise<OpPayload | null> {
    const { vault } = this.#require();
    const grant = vault.grants.find((item) => item.epoch === op.epoch);
    if (grant === undefined || !isSyncAppId(op.appId) || !vault.apps.includes(op.appId)) return null;
    try {
      const crypto = await this.#appCrypto(grant, op.appId);
      const text = await openText(crypto.content, op.box, opContext(vault.vaultId, op));
      const payload = parseJson(text, isOpPayload, () => new SyncError("decrypt_failed", "Malformed operation."));
      const { record } = payload;
      const expected = await crypto.blindRecordId(record.type, record.recordId);
      return record.appId === op.appId && expected === op.recordId ? payload : null;
    } catch (error) {
      if (error instanceof SyncError) return null;
      throw error;
    }
  }

  #applyRemote(payloads: readonly OpPayload[], progress: { cursor: number; rejected: number }): Promise<void> {
    return this.#local.run(async () => {
      // Merge the page into one delta per record first; big records are then copied once, not per operation.
      const deltas = new Map<string, StoredRecord>();
      let clock = this.#meta.clock;
      let newest: Hlc | null = null;
      for (const { hlc, record } of payloads) {
        const key = recordKey(record);
        deltas.set(key, mergeRecords(deltas.get(key), record));
        if (newest === null || compareHlc(hlc, newest) > 0) newest = hlc;
      }
      if (newest !== null) clock = receiveHlc(clock, newest, this.#now());
      const records = [...deltas].map(([key, delta]) => mergeRecords(this.#records.get(key), delta));
      await this.#commit({
        meta: {
          ...this.#meta,
          clock,
          cursor: progress.cursor,
          rejectedOps: this.#meta.rejectedOps + progress.rejected,
        },
        records,
      });
      if (records.length > 0) this.#emit({ type: "records", origin: "remote", records: records.map(refOf) });
      this.#emitState();
    });
  }

  /**
   * First sync: start from snapshots, and replay from the beginning only the
   * apps that have none. The cursor moves at the end, so an interrupted
   * bootstrap simply runs again.
   */
  async #bootstrap(): Promise<void> {
    const { vault, auth } = this.#require();
    const snapshots = await this.#transport.fetchSnapshots(auth);
    const uncovered: SyncAppId[] = [];
    let start = Number.POSITIVE_INFINITY;
    for (const appId of vault.apps) {
      const snapshot = snapshots.find((item) => item.appId === appId);
      const payload = snapshot === undefined ? null : await this.#openSnapshot(appId, snapshot);
      if (snapshot === undefined || payload === null) {
        uncovered.push(appId);
        continue;
      }
      start = Math.min(start, snapshot.cursor);
      await this.#applyRemote(
        payload.records.map((record) => ({ hlc: payload.clock, record })),
        { cursor: 0, rejected: 0 },
      );
    }
    if (!Number.isFinite(start)) start = 0;
    let since = 0;
    while (uncovered.length > 0 && since < start) {
      const page = await this.#fetchPage(since, uncovered);
      await this.#applyRemote(page.payloads, { cursor: 0, rejected: page.rejected });
      since = page.cursor;
      if (!page.hasMore && since < start) {
        throw new SyncError("relay_rollback", "The sync server lost data it had before.");
      }
    }
    await this.#local.run(() => this.#commit({ meta: { ...this.#meta, cursor: start, bootstrapped: true } }));
  }

  /** `null` when unreadable: the operations are replayed instead. */
  async #openSnapshot(appId: SyncAppId, snapshot: EncryptedSnapshot): Promise<SnapshotPayload | null> {
    const { vault } = this.#require();
    const grant = vault.grants.find((item) => item.epoch === snapshot.epoch);
    if (grant === undefined) return null;
    try {
      const { content } = await this.#appCrypto(grant, appId);
      const context = snapshotContext(vault.vaultId, appId, snapshot.epoch, snapshot.cursor);
      const payload = parseJson(
        await openText(content, snapshot.box, context),
        isSnapshotPayload,
        () => new SyncError("decrypt_failed", "Malformed snapshot."),
      );
      return payload.records.every((record) => record.appId === appId) ? payload : null;
    } catch (error) {
      if (error instanceof SyncError) return null;
      throw error;
    }
  }

  // --- Keys ----------------------------------------------------------------

  /** Retries work that lost a race against a key rotation or a newly joined device. */
  async #withFreshKeys<T>(work: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await work();
      } catch (error) {
        const raced = hasCode(error, "stale_epoch") || hasCode(error, "conflict");
        if (!raced || attempt >= MAX_CONFLICT_RETRIES) throw error;
        await this.#refreshKeys();
      }
    }
  }

  async #ensureEpoch(epoch: number): Promise<void> {
    if (epoch > this.#require().grant.epoch) await this.#refreshKeys();
    const current = this.#require().grant.epoch;
    if (epoch > current) throw new SyncError("missing_key", "The relay has no key for the current epoch.");
    // Encrypting with an old key again is exactly what a revoked device would want.
    if (epoch < current) throw new SyncError("relay_rollback", "The sync server went back to an old key.");
  }

  async #refreshKeys(): Promise<void> {
    const { vault, auth, grant } = this.#require();
    const wrapped = await this.#transport.fetchKeyGrants(auth, grant.epoch);
    if (wrapped.length === 0) return;
    const grants = [...vault.grants];
    const { agreementPrivate } = this.#requireSession();
    for (const item of wrapped) {
      grants.push(await nextGrant(grants, item, agreementPrivate, vault.vaultId, `device:${vault.deviceId}`));
    }
    await this.#local.run(() => this.#commit({ vault: { ...this.#require().vault, grants } }));
    this.#emitState();
  }

  #appCrypto(grant: KeyGrant, appId: SyncAppId): Promise<AppCrypto> {
    const { appCrypto } = this.#requireSession();
    const key = `${grant.epoch}:${appId}`;
    let crypto = appCrypto.get(key);
    if (crypto === undefined) {
      crypto = appKeyFrom(grant, appId).then(createAppCrypto);
      appCrypto.set(key, crypto);
    }
    return crypto;
  }

  // --- Local state ---------------------------------------------------------

  #status(): SyncStatus {
    if (this.#vault === null) return "uninitialized";
    return this.#meta.revoked ? "revoked" : "ready";
  }

  #freshMeta(deviceId: string): Meta {
    return {
      clock: createHlc(clockNode(deviceId), this.#now()),
      cursor: 0,
      bootstrapped: false,
      outboxSeq: 0,
      rejectedOps: 0,
      lastSyncedAt: null,
      revoked: false,
    };
  }

  #requireEmpty(): void {
    if (this.#vault !== null) {
      throw new SyncError("already_initialized", "This device already belongs to a vault. Reset it first.");
    }
  }

  #requireSession(): Session {
    if (this.#session === null) throw new SyncError("not_initialized", "Create or join a vault first.");
    return this.#session;
  }

  #require(): { vault: VaultData; auth: DeviceAuth; grant: KeyGrant } {
    const { auth } = this.#requireSession();
    if (this.#vault === null) throw new SyncError("not_initialized", "Create or join a vault first.");
    return { vault: this.#vault, auth, grant: currentGrant(this.#vault) };
  }

  #requireFull(): { vault: VaultData; auth: DeviceAuth; grant: Extract<KeyGrant, { access: "full" }> } {
    const { vault, auth, grant } = this.#require();
    if (grant.access !== "full") {
      throw new SyncError("insufficient_access", "This device was added for some apps only. Use a full device.");
    }
    return { vault, auth, grant };
  }

  async #adopt(
    identity: NewIdentity,
    membership: Pick<VaultData, "vaultId" | "access" | "apps" | "grants" | "recoveryPublicKey"> & {
      readonly account?: LinkedAccount | null;
    },
  ): Promise<void> {
    const vault: VaultData = {
      vaultId: membership.vaultId,
      deviceId: identity.deviceId,
      deviceName: identity.deviceName,
      access: membership.access,
      apps: membership.apps,
      grants: membership.grants,
      signingKey: await exportPrivateJwk(identity.signing.privateKey),
      agreementKey: await exportPrivateJwk(identity.agreement.privateKey),
      recoveryPublicKey: membership.recoveryPublicKey,
      account: membership.account ?? null,
    };
    this.#session = await openSession(vault);
    await this.#local.run(() => this.#commit({ vault, meta: this.#freshMeta(identity.deviceId) }));
    this.#lastError = null;
    this.#emitState();
  }

  async #load(): Promise<void> {
    const corrupt = () => new SyncError("storage_unavailable", "The local sync data is damaged.");
    const vaultText = await this.#storage.get(VAULT_KEY);
    if (vaultText === null) return;
    const vault = parseJson(vaultText, isVaultData, corrupt);
    if (vault.grants.length === 0) throw corrupt();
    const metaText = await this.#storage.get(META_KEY);
    const meta = metaText === null ? this.#freshMeta(vault.deviceId) : parseJson(metaText, isMeta, corrupt);
    // A new node per run: stamps stay unique even if stored state was rolled back or copied.
    this.#meta = { ...meta, clock: { ...meta.clock, node: clockNode(vault.deviceId) } };
    for (const [key, text] of await this.#storage.list("record:")) {
      this.#records.set(key, parseJson(text, isStoredRecord, corrupt));
    }
    for (const [key, text] of await this.#storage.list("outbox:")) {
      this.#outbox.set(key, parseJson(text, isOutboxEntry, corrupt));
    }
    this.#session = await openSession(vault);
    this.#vault = vault;
  }

  /** One atomic storage write, then memory. Call with the local lock held. */
  async #commit(change: {
    readonly vault?: VaultData;
    readonly meta?: Meta;
    readonly records?: readonly StoredRecord[];
    readonly outboxAdd?: ReadonlyArray<readonly [string, OutboxEntry]>;
    readonly outboxRemove?: readonly string[];
  }): Promise<void> {
    const { vault, meta, records = [], outboxAdd = [], outboxRemove = [] } = change;
    const writes: StorageWrite[] = [
      ...records.map((record) => [recordKey(record), JSON.stringify(record)] as const),
      ...outboxAdd.map(([key, entry]) => [key, JSON.stringify(entry)] as const),
      ...outboxRemove.map((key) => [key, null] as const),
    ];
    if (vault !== undefined) writes.push([VAULT_KEY, JSON.stringify(vault)]);
    if (meta !== undefined) writes.push([META_KEY, JSON.stringify(meta)]);
    await this.#storage.write(writes);
    if (vault !== undefined) this.#vault = vault;
    if (meta !== undefined) this.#meta = meta;
    for (const record of records) this.#records.set(recordKey(record), record);
    for (const [key, entry] of outboxAdd) this.#outbox.set(key, entry);
    for (const key of outboxRemove) this.#outbox.delete(key);
    this.#state = null;
  }

  #emitState(): void {
    this.#state = null;
    this.#emit({ type: "state", state: this.getState() });
  }

  #emit(event: SyncEvent): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(event);
      } catch (error) {
        // A broken listener must not leave a sync half done.
        this.#reportListenerError(error);
      }
    }
  }

  #reportListenerError(error: unknown): void {
    try {
      if (this.#onListenerError) return this.#onListenerError(error);
    } catch {
      // A broken hook gets the same treatment as no hook.
    }
    console.error("Efektif Sync: listener_error");
  }

  async #poll<T>(check: () => Promise<T | null>, options: WaitOptions): Promise<T> {
    const interval = options.pollIntervalMs ?? 1500;
    const timeout = options.timeoutMs ?? Number.POSITIVE_INFINITY;
    if (!(interval >= 1 && interval <= MAX_TIMER_MS)) {
      throw new SyncError("invalid_input", "The poll interval must be between 1 ms and 24 days.");
    }
    if (!(timeout >= 0)) throw new SyncError("invalid_input", "The timeout cannot be negative.");
    const deadline = Date.now() + timeout;
    for (;;) {
      options.signal?.throwIfAborted();
      const result = await check();
      if (result !== null) return result;
      if (Date.now() + interval > deadline) {
        throw new SyncError("pairing_expired", "The other device did not answer in time.");
      }
      await sleep(interval, options.signal);
    }
  }
}

export type SyncResult = { readonly pushed: number; readonly pulled: number; readonly cursor: number };

// --- Helpers ---------------------------------------------------------------

/** Rejects with the signal's reason as soon as it aborts. */
const sleep = (ms: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });

const hasCode = (error: unknown, code: SyncErrorCode): boolean => error instanceof SyncError && error.code === code;

const clockNode = (deviceId: string) => `${deviceId}.${toBase64Url(randomBytes(6))}`;

const refOf = ({ appId, type, recordId }: StoredRecord): RecordRef => ({ appId, type, recordId });

const linkedAccount = ({ accountId, email }: AccountInfo): LinkedAccount => ({ accountId, email: email ?? null });

function lastOf(grants: readonly KeyGrant[]): KeyGrant {
  const grant = grants.at(-1);
  if (grant === undefined) throw new SyncError("missing_key", "The vault has no keys.");
  return grant;
}
const currentGrant = (vault: VaultData): KeyGrant => lastOf(vault.grants);

const fullGrants = (vault: VaultData) => vault.grants.filter((grant) => grant.access === "full");

function mergeRecords(current: StoredRecord | undefined, delta: StoredRecord): StoredRecord {
  if (current === undefined) return delta;
  // Both come from the same record key, so their types match.
  return { ...refOf(delta), state: resolverFor<RecordType>(delta.type).merge(current.state, delta.state) };
}

async function nextGrant(
  grants: readonly KeyGrant[],
  wrapped: Parameters<typeof unwrapGrant>[0],
  privateKey: CryptoKey,
  vaultId: string,
  recipient: string,
): Promise<KeyGrant> {
  const previous = lastOf(grants);
  if (wrapped.epoch !== previous.epoch + 1) throw new SyncError("missing_key", "The relay skipped a key.");
  const grant = await unwrapGrant(wrapped, privateKey, {
    vaultId,
    recipient,
    chainKey: await chainKeyFrom(previous),
  });
  if (grant.access !== previous.access) throw new SyncError("decrypt_failed", "Key grant has the wrong access.");
  return grant;
}

async function createIdentity(deviceName: string): Promise<NewIdentity> {
  const name = deviceName.trim();
  if (name === "" || name.length > MAX_NAME_LENGTH) {
    throw new SyncError("invalid_input", `Give this device a name of up to ${MAX_NAME_LENGTH} characters.`);
  }
  const [signing, agreement] = await Promise.all([generateSigningKeyPair(), generateAgreementKeyPair()]);
  return {
    deviceId: randomId(),
    deviceName: name,
    signing,
    agreement,
    signingPublic: await exportPublicKey(signing.publicKey),
    agreementPublic: await exportPublicKey(agreement.publicKey),
  };
}

const authOf = (vaultId: string, identity: NewIdentity): DeviceAuth => ({
  vaultId,
  deviceId: identity.deviceId,
  signingKey: identity.signing.privateKey,
});

async function openSession(vault: VaultData): Promise<Session> {
  const [signingKey, agreementPrivate] = await Promise.all([
    importPrivateJwk(vault.signingKey, "signing"),
    importPrivateJwk(vault.agreementKey, "agreement"),
  ]);
  return {
    auth: { vaultId: vault.vaultId, deviceId: vault.deviceId, signingKey },
    agreementPrivate,
    appCrypto: new Map(),
  };
}

async function deviceRecord(
  vaultId: string,
  grant: KeyGrant,
  identity: NewIdentity,
  access: Access,
  apps: readonly SyncAppId[],
): Promise<DeviceRecord> {
  if (grant.access !== "full") throw new SyncError("insufficient_access", "Only full devices can add devices.");
  const device: CertifiedDevice = {
    deviceId: identity.deviceId,
    signingKey: identity.signingPublic,
    agreementKey: identity.agreementPublic,
    access,
    apps,
  };
  return {
    ...device,
    name: await sealName(vaultId, grant, identity.deviceId, identity.deviceName),
    cert: await certifyDevice(fromBase64Url(grant.vaultKey), grant.epoch, vaultId, device),
  };
}

const isCertified = (
  vaultId: string,
  grant: Extract<KeyGrant, { access: "full" }>,
  device: DeviceRecord,
): Promise<boolean> => verifyDeviceCert(fromBase64Url(grant.vaultKey), grant.epoch, vaultId, device);

const nameContext = (vaultId: string, epoch: number, deviceId: string) => ({
  vaultId,
  appId: "suite",
  epoch,
  recordId: `device:${deviceId}`,
  purpose: "device-name",
});

const nameKey = async (grant: KeyGrant) => importAesKey(await hkdf(await memberKeyFrom(grant), "device-name"));

async function sealName(vaultId: string, grant: KeyGrant, deviceId: string, name: string): Promise<SealedBox> {
  return sealJson(await nameKey(grant), name, nameContext(vaultId, grant.epoch, deviceId));
}

async function openName(vault: VaultData, device: DeviceRecord): Promise<string | null> {
  const grant = vault.grants.find((item) => item.epoch === device.cert.epoch);
  if (grant === undefined) return null;
  try {
    const context = nameContext(vault.vaultId, grant.epoch, device.deviceId);
    const text = await openText(await nameKey(grant), device.name, context);
    return parseJson(text, isString, () => new SyncError("decrypt_failed", "Malformed device name."));
  } catch {
    return null;
  }
}

const opContext = (vaultId: string, op: Omit<EncryptedOp, "box">) => ({
  vaultId,
  appId: op.appId,
  epoch: op.epoch,
  recordId: op.recordId,
  purpose: `op:${op.deviceId}:${op.opId}`,
});

const snapshotContext = (vaultId: string, appId: SyncAppId, epoch: number, cursor: number) => ({
  vaultId,
  appId,
  epoch,
  recordId: "snapshot",
  purpose: `cursor:${cursor}`,
});
