import { isEncryptedAccountBackup, type EncryptedAccountBackup } from "../crypto/account-backup.ts";
import type { SealedBox } from "../crypto/aead.ts";
import type { WrappedGrant } from "../crypto/grants.ts";
import { importPublicKey, recoveryVerifier } from "../crypto/keys.ts";
import {
  isPairingApproval,
  isPairingResponse,
  MAX_PAIRING_TTL_MS,
  PAIRING_APPROVAL_WINDOW_MS,
  type PairingApproval,
  type PairingResponse,
} from "../crypto/pairing.ts";
import { SyncError, type SyncErrorCode } from "../errors.ts";
import { arrayOf, canonicalJson, isCount, isString, parseJson, shape, type Guard } from "../json.ts";
import { RelayClient } from "./client.ts";
import { verifyRequest, type RelayRequest, type RelayResponse } from "./signing.ts";
import {
  isDeviceRecord,
  isEncryptedOp,
  isEncryptedSnapshot,
  isKeyRotation,
  isVaultCreation,
  type DeviceRecord,
  type EncryptedOp,
  type EncryptedSnapshot,
  type KeyRotation,
  type ListedDevice,
  type SequencedOp,
} from "./types.ts";

const MAX_CLOCK_SKEW_MS = 5 * 60_000;
const MAX_BATCH = 500;

type StoredDevice = { record: DeviceRecord; createdAt: number; revokedAt: number | null; grants: WrappedGrant[] };

type StoredVault = {
  readonly id: string;
  epoch: number;
  readonly recoveryVerifier: string;
  readonly recoveryRoot: SealedBox;
  readonly recoveryGrants: WrappedGrant[];
  readonly devices: Map<string, StoredDevice>;
  readonly ops: SequencedOp[];
  readonly opIds: Set<string>;
  readonly snapshots: Map<string, EncryptedSnapshot>;
  lastRotationId: string | null;
};

type StoredPairing = {
  readonly vaultId: string;
  readonly deviceId: string;
  expiresAt: number;
  response: PairingResponse | null;
  approval: PairingApproval | null;
};

export type InMemoryRelayOptions = {
  readonly now?: () => number;
  /** Resolves an Efektif Account access token to its account id. Without it, account backups are off. */
  readonly verifyAccountToken?: (token: string) => Promise<string | null>;
};

type Caller = { readonly vault: StoredVault; readonly device: StoredDevice };

/**
 * Reference relay: the rules a production relay must enforce, over plain
 * request/response values so it can sit behind any HTTP server or in a test.
 * All state changes happen after the last `await`, which keeps them atomic.
 */
export class InMemoryRelay {
  readonly #now: () => number;
  readonly #verifyAccountToken: InMemoryRelayOptions["verifyAccountToken"];
  readonly #vaults = new Map<string, StoredVault>();
  readonly #pairings = new Map<string, StoredPairing>();
  readonly #backups = new Map<string, EncryptedAccountBackup>();
  /** Nonce → when it may be forgotten. */
  readonly #nonces = new Map<string, number>();

  constructor(options: InMemoryRelayOptions = {}) {
    this.#now = options.now ?? Date.now;
    this.#verifyAccountToken = options.verifyAccountToken;
  }

  async handle(input: RelayRequest): Promise<RelayResponse> {
    const headers = Object.fromEntries(Object.entries(input.headers).map(([key, value]) => [key.toLowerCase(), value]));
    try {
      return { status: 200, body: JSON.stringify((await this.#route({ ...input, headers })) ?? {}) };
    } catch (error) {
      const known = error instanceof SyncError;
      const code = known ? error.code : "relay_error";
      return {
        status: known ? (error.status ?? 400) : 500,
        body: JSON.stringify({ error: code, serverTime: Math.floor(this.#now()) }),
      };
    }
  }

  /** Everything an attacker with the relay's database would see. */
  inspect(vaultId: string): { epoch: number; ops: readonly SequencedOp[]; snapshots: readonly EncryptedSnapshot[] } {
    const vault = this.#vault(vaultId);
    return { epoch: vault.epoch, ops: [...vault.ops], snapshots: [...vault.snapshots.values()] };
  }

  async #route(request: RelayRequest): Promise<unknown> {
    const url = new URL(request.path, "https://relay.invalid");
    const [version, root, first = "", second, third] = url.pathname.split("/").slice(1).map(decodeURIComponent);
    if (version !== "v1") throw reject(404, "not_found");
    const route = `${request.method} ${root}`;

    if (route === "GET account-backup") return this.#getAccountBackup(request);
    if (route === "POST pairings" && first === "") return this.#openPairing(request);
    if (root === "pairings") {
      switch (`${request.method} ${second ?? ""}`) {
        case "POST response":
          return this.#answerPairing(request, first);
        case "GET response":
          return { response: (await this.#ownPairing(request, first)).response };
        case "POST approval":
          return this.#approvePairing(request, first);
        case "GET approval":
          return { approval: this.#pairing(first).approval };
        case "DELETE ":
          await this.#ownPairing(request, first);
          this.#pairings.delete(first);
          return;
      }
    }
    if (root === "vaults") {
      switch (`${request.method} ${second ?? ""}`) {
        case "POST ":
          return this.#createVault(request, first);
        case "GET recovery":
          return this.#getRecovery(request, first);
        case "POST devices":
          return this.#registerDevice(request, first);
        case "GET devices":
          return this.#listDevices(request, first);
        case "POST rotate":
          return this.#rotate(request, first);
        case "GET keys": {
          const { device } = await this.#authenticate(request, first);
          const since = count(url, "since");
          return { grants: device.grants.filter((grant) => grant.epoch > since) };
        }
        case "POST ops":
          return this.#push(request, first);
        case "GET ops":
          return this.#pull(request, first, url);
        case "GET snapshots": {
          const { vault, device } = await this.#authenticate(request, first);
          return { snapshots: [...vault.snapshots.values()].filter((item) => mayUse(device, item.appId)) };
        }
        case "PUT snapshots":
          return this.#putSnapshot(request, first, third ?? "");
        case "PUT account-backup":
          return this.#putAccountBackup(request, first);
      }
    }
    throw reject(404, "not_found");
  }

  // --- Authentication ------------------------------------------------------

  async #authenticate(request: RelayRequest, vaultId: string): Promise<Caller> {
    const vault = this.#vaults.get(vaultId);
    const device = vault?.devices.get(request.headers["x-sync-device"] ?? "");
    if (vault === undefined || device === undefined || request.headers["x-sync-vault"] !== vaultId) {
      throw reject(401, "unauthorized");
    }
    await this.#checkSignature(request, device.record.signingKey);
    if (device.revokedAt !== null) throw reject(403, "device_revoked");
    return { vault, device };
  }

  async #authenticateFull(request: RelayRequest, vaultId: string): Promise<Caller> {
    const caller = await this.#authenticate(request, vaultId);
    if (caller.device.record.access !== "full") throw reject(403, "insufficient_access");
    return caller;
  }

  async #checkSignature(request: RelayRequest, signingKey: string): Promise<void> {
    const now = this.#now();
    const timestamp = Number(request.headers["x-sync-timestamp"] ?? Number.NaN);
    const nonce = `${request.headers["x-sync-device"]}:${request.headers["x-sync-nonce"] ?? ""}`;
    if (!(await verifyRequest(request, await importPublicKey(signingKey, "signing")))) {
      throw reject(401, "unauthorized");
    }
    if (!(Math.abs(now - timestamp) <= MAX_CLOCK_SKEW_MS)) throw reject(401, "clock_skew");
    for (const [seen, forgetAt] of this.#nonces) if (forgetAt < now) this.#nonces.delete(seen);
    if (this.#nonces.has(nonce)) throw reject(401, "replayed_request");
    this.#nonces.set(nonce, timestamp + MAX_CLOCK_SKEW_MS);
  }

  async #checkRecovery(request: RelayRequest, vaultId: string): Promise<StoredVault> {
    const vault = this.#vault(vaultId);
    const key = request.headers["x-sync-recovery"] ?? "";
    // Comparing hashes: the timing says nothing useful about the key.
    if (key === "" || (await recoveryVerifier(key)) !== vault.recoveryVerifier) throw reject(401, "unauthorized");
    return vault;
  }

  #vault(vaultId: string): StoredVault {
    const vault = this.#vaults.get(vaultId);
    if (vault === undefined) throw reject(404, "not_found");
    return vault;
  }

  // --- Vault and devices ---------------------------------------------------

  async #createVault(request: RelayRequest, vaultId: string): Promise<void> {
    const body = read(request, isVaultCreation);
    const { device } = body;
    if (request.headers["x-sync-vault"] !== vaultId || request.headers["x-sync-device"] !== device.deviceId) {
      throw reject(401, "unauthorized");
    }
    await this.#checkSignature(request, device.signingKey);
    const existing = this.#vaults.get(vaultId);
    if (existing !== undefined) {
      if (existing.devices.get(device.deviceId)?.record.signingKey === device.signingKey) return;
      throw reject(409, "conflict");
    }
    if (device.access !== "full" || device.cert.epoch !== 1) throw reject(400, "bad_request");
    this.#vaults.set(vaultId, {
      id: vaultId,
      epoch: 1,
      recoveryVerifier: body.recoveryVerifier,
      recoveryRoot: body.recoveryRoot,
      recoveryGrants: [],
      devices: new Map([[device.deviceId, this.#newDevice(device)]]),
      ops: [],
      opIds: new Set(),
      snapshots: new Map(),
      lastRotationId: null,
    });
  }

  #newDevice(record: DeviceRecord): StoredDevice {
    return { record, createdAt: Math.floor(this.#now()), revokedAt: null, grants: [] };
  }

  async #getRecovery(request: RelayRequest, vaultId: string): Promise<unknown> {
    const vault = await this.#checkRecovery(request, vaultId);
    return { epoch: vault.epoch, root: vault.recoveryRoot, grants: vault.recoveryGrants };
  }

  async #registerDevice(request: RelayRequest, vaultId: string): Promise<void> {
    const device = read(request, isDeviceRecord);
    let vault: StoredVault;
    if (request.headers["x-sync-recovery"] === undefined) {
      vault = (await this.#authenticateFull(request, vaultId)).vault;
    } else {
      vault = await this.#checkRecovery(request, vaultId);
      if (request.headers["x-sync-device"] !== device.deviceId) throw reject(401, "unauthorized");
      await this.#checkSignature(request, device.signingKey);
    }
    await importPublicKey(device.signingKey, "signing");
    const existing = vault.devices.get(device.deviceId);
    if (existing !== undefined) {
      if (existing.revokedAt === null && existing.record.signingKey === device.signingKey) return;
      throw reject(409, "conflict");
    }
    if (device.cert.epoch !== vault.epoch) throw reject(409, "stale_epoch");
    vault.devices.set(device.deviceId, this.#newDevice(device));
  }

  async #listDevices(request: RelayRequest, vaultId: string): Promise<unknown> {
    const { vault } = await this.#authenticate(request, vaultId);
    const devices: ListedDevice[] = [...vault.devices.values()].map(({ record, createdAt, revokedAt }) => ({
      ...record,
      createdAt,
      revokedAt,
    }));
    return { epoch: vault.epoch, devices };
  }

  async #rotate(request: RelayRequest, vaultId: string): Promise<void> {
    const rotation: KeyRotation = read(request, isKeyRotation);
    const { vault, device: caller } = await this.#authenticateFull(request, vaultId);
    if (vault.lastRotationId === rotation.rotationId) return;
    if (rotation.epoch !== vault.epoch + 1) throw reject(409, "stale_epoch");

    const active = [...vault.devices.values()].filter((device) => device.revokedAt === null);
    const staying = new Map(rotation.devices.map((device) => [device.deviceId, device]));
    const leaving = new Set(rotation.revoke);
    if (leaving.has(caller.record.deviceId)) throw reject(400, "bad_request");
    // A device that joined meanwhile must be re-keyed too; the caller lists again and retries.
    const covered = active.every(({ record }) => staying.has(record.deviceId) !== leaving.has(record.deviceId));
    if (!covered || staying.size + leaving.size !== active.length) throw reject(409, "conflict");
    const epochs = [
      rotation.recoveryGrant.epoch,
      ...rotation.devices.flatMap((device) => [device.cert.epoch, device.grant.epoch]),
    ];
    if (epochs.some((epoch) => epoch !== rotation.epoch)) throw reject(400, "bad_request");

    for (const device of active) {
      const update = staying.get(device.record.deviceId);
      if (update === undefined) {
        device.revokedAt = Math.floor(this.#now());
        device.grants = [];
      } else {
        device.record = { ...device.record, name: update.name, cert: update.cert };
        device.grants.push(update.grant);
      }
    }
    vault.recoveryGrants.push(rotation.recoveryGrant);
    vault.epoch = rotation.epoch;
    vault.lastRotationId = rotation.rotationId;
  }

  // --- Data ----------------------------------------------------------------

  async #push(request: RelayRequest, vaultId: string): Promise<unknown> {
    const { ops } = read(request, shape<{ ops: EncryptedOp[] }>({ ops: arrayOf(isEncryptedOp) }));
    const { vault, device } = await this.#authenticate(request, vaultId);
    if (ops.length > MAX_BATCH) throw reject(413, "bad_request");
    const fresh = ops.filter((op) => !vault.opIds.has(op.opId));
    if (fresh.some((op) => op.deviceId !== device.record.deviceId || !mayUse(device, op.appId))) {
      throw reject(403, "forbidden");
    }
    if (fresh.some((op) => op.epoch !== vault.epoch)) throw reject(409, "stale_epoch");
    for (const op of fresh) {
      if (vault.opIds.has(op.opId)) continue;
      vault.opIds.add(op.opId);
      vault.ops.push({ ...op, seq: vault.ops.length + 1 });
    }
    return { head: vault.ops.length };
  }

  async #pull(request: RelayRequest, vaultId: string, url: URL): Promise<unknown> {
    const { vault, device } = await this.#authenticate(request, vaultId);
    const since = count(url, "since");
    const limit = Math.min(Math.max(count(url, "limit"), 1), MAX_BATCH);
    const apps = new Set((url.searchParams.get("apps") ?? "").split(","));
    const wanted = vault.ops.slice(since).filter((op) => apps.has(op.appId) && mayUse(device, op.appId));
    const ops = wanted.slice(0, limit);
    const hasMore = wanted.length > ops.length;
    const head = vault.ops.length;
    // Past the last page the cursor also skips operations of other apps.
    const cursor = hasMore ? (ops.at(-1)?.seq ?? head) : Math.max(since, head);
    return { ops, cursor, head, hasMore, epoch: vault.epoch };
  }

  async #putSnapshot(request: RelayRequest, vaultId: string, appId: string): Promise<void> {
    const snapshot = read(request, isEncryptedSnapshot);
    const { vault, device } = await this.#authenticate(request, vaultId);
    if (snapshot.appId !== appId || snapshot.cursor > vault.ops.length) throw reject(400, "bad_request");
    if (!mayUse(device, appId)) throw reject(403, "forbidden");
    if (snapshot.epoch !== vault.epoch) throw reject(409, "stale_epoch");
    if (snapshot.cursor >= (vault.snapshots.get(appId)?.cursor ?? 0)) vault.snapshots.set(appId, snapshot);
  }

  // --- Pairing mailbox -----------------------------------------------------

  #pairing(pairingId: string): StoredPairing {
    const pairing = this.#pairings.get(pairingId);
    if (pairing === undefined) throw reject(404, "not_found");
    if (this.#now() >= pairing.expiresAt) {
      throw reject(410, "pairing_expired");
    }
    return pairing;
  }

  async #ownPairing(request: RelayRequest, pairingId: string): Promise<StoredPairing> {
    const caller = await this.#authenticateFull(request, request.headers["x-sync-vault"] ?? "");
    const pairing = this.#pairing(pairingId);
    if (pairing.vaultId !== caller.vault.id || pairing.deviceId !== caller.device.record.deviceId) {
      throw reject(404, "not_found");
    }
    return pairing;
  }

  async #openPairing(request: RelayRequest): Promise<void> {
    const { pairingId, expiresAt } = read(
      request,
      shape<{ pairingId: string; expiresAt: number }>({ pairingId: isString, expiresAt: isCount }),
    );
    const { vault, device } = await this.#authenticateFull(request, request.headers["x-sync-vault"] ?? "");
    const now = this.#now();
    for (const [id, pairing] of this.#pairings) {
      if (now >= pairing.expiresAt + MAX_PAIRING_TTL_MS) this.#pairings.delete(id);
    }
    const existing = this.#pairings.get(pairingId);
    if (existing !== undefined) {
      if (existing.deviceId === device.record.deviceId && existing.response === null) return;
      throw reject(409, "pairing_used");
    }
    if (now >= expiresAt) throw reject(410, "pairing_expired");
    this.#pairings.set(pairingId, {
      vaultId: vault.id,
      deviceId: device.record.deviceId,
      expiresAt: Math.min(expiresAt, now + MAX_PAIRING_TTL_MS),
      response: null,
      approval: null,
    });
  }

  #answerPairing(request: RelayRequest, pairingId: string): void {
    const response = read(request, isPairingResponse);
    const pairing = this.#pairing(pairingId);
    if (pairing.response !== null) {
      if (canonicalJson(pairing.response) === canonicalJson(response)) return;
      throw reject(409, "pairing_used");
    }
    pairing.response = response;
    pairing.expiresAt = this.#now() + PAIRING_APPROVAL_WINDOW_MS;
  }

  async #approvePairing(request: RelayRequest, pairingId: string): Promise<void> {
    const approval = read(request, isPairingApproval);
    const pairing = await this.#ownPairing(request, pairingId);
    if (pairing.response === null) throw reject(409, "conflict");
    if (pairing.approval !== null && canonicalJson(pairing.approval) !== canonicalJson(approval)) {
      throw reject(409, "pairing_used");
    }
    pairing.approval = approval;
  }

  // --- Account backup ------------------------------------------------------

  async #account(request: RelayRequest): Promise<string> {
    if (this.#verifyAccountToken === undefined) throw reject(501, "unsupported");
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
    const accountId = token === undefined ? null : await this.#verifyAccountToken(token);
    if (accountId === null) throw reject(401, "unauthorized");
    return accountId;
  }

  async #putAccountBackup(request: RelayRequest, vaultId: string): Promise<void> {
    const backup = read(request, isEncryptedAccountBackup);
    await this.#authenticateFull(request, vaultId);
    const accountId = await this.#account(request);
    if (backup.vaultId !== vaultId) throw reject(400, "bad_request");
    this.#backups.set(accountId, backup);
  }

  async #getAccountBackup(request: RelayRequest): Promise<unknown> {
    return { backup: this.#backups.get(await this.#account(request)) ?? null };
  }
}

/** Talks to an `InMemoryRelay` with the same signed requests as over HTTP. Share one relay between devices. */
export class InMemoryRelayTransport extends RelayClient {
  readonly relayUrl: string = "memory://relay";
  readonly relay: InMemoryRelay;

  constructor(relay: InMemoryRelay = new InMemoryRelay(), options: { readonly now?: () => number } = {}) {
    super(options.now ?? Date.now);
    this.relay = relay;
  }

  protected async deliver(build: () => Promise<RelayRequest>): Promise<RelayResponse> {
    return this.relay.handle(await build());
  }
}

const mayUse = ({ record }: StoredDevice, appId: string): boolean =>
  record.access === "full" || (record.apps as readonly string[]).includes(appId);

const reject = (status: number, code: SyncErrorCode) => new SyncError(code, code, { status });

const read = <T>(request: RelayRequest, guard: Guard<T>): T =>
  parseJson(request.body, guard, () => reject(400, "bad_request"));

function count(url: URL, name: string): number {
  const value = Number(url.searchParams.get(name) ?? 0);
  if (!isCount(value)) throw reject(400, "bad_request");
  return value;
}
