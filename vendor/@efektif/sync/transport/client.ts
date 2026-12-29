import type { SyncAppId } from "../apps.ts";
import { isEncryptedAccountBackup, type EncryptedAccountBackup } from "../crypto/account-backup.ts";
import { isWrappedGrant, type WrappedGrant } from "../crypto/grants.ts";
import { isPairingApproval, isPairingResponse, type PairingApproval, type PairingResponse } from "../crypto/pairing.ts";
import { SYNC_ERROR_CODES, SyncError } from "../errors.ts";
import { arrayOf, isCount, isObject, literal, nullable, parseJson, shape, type Guard } from "../json.ts";
import { signRequest, type RelayRequest, type RelayResponse } from "./signing.ts";
import {
  isEncryptedSnapshot,
  isListedDevice,
  isPullPage,
  isRecoveryData,
  type DeviceAuth,
  type DeviceRecord,
  type EncryptedOp,
  type EncryptedSnapshot,
  type KeyRotation,
  type ListedDevice,
  type PullPage,
  type RecoveryData,
  type SyncTransport,
  type VaultCreation,
} from "./types.ts";

type Call<T> = {
  readonly method: "GET" | "POST" | "PUT" | "DELETE";
  readonly path: string;
  readonly auth?: DeviceAuth;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly expect: Guard<T>;
};

const isErrorCode = literal(...SYNC_ERROR_CODES);
const id = encodeURIComponent;

/** The relay protocol. Subclasses only move requests. */
export abstract class RelayClient implements SyncTransport {
  abstract readonly relayUrl: string;
  readonly #now: () => number;
  /** Learned from the relay, so a device with a wrong clock can still sign requests. */
  #clockOffset = 0;

  protected constructor(now: () => number) {
    this.#now = now;
  }

  /** `build` signs afresh on every call: a nonce is only good for one attempt. */
  protected abstract deliver(build: () => Promise<RelayRequest>): Promise<RelayResponse>;

  async #call<T>(call: Call<T>, retriedClock = false): Promise<T> {
    const request = {
      method: call.method,
      path: call.path,
      body: call.body === undefined ? "" : JSON.stringify(call.body),
    };
    const response = await this.deliver(async () => ({
      ...request,
      headers: {
        ...(request.body === "" ? {} : { "content-type": "application/json" }),
        ...call.headers,
        ...(call.auth === undefined ? {} : await signRequest(request, call.auth, this.#now() + this.#clockOffset)),
      },
    }));
    if (response.status >= 200 && response.status < 300) {
      return parseJson(
        response.body,
        call.expect,
        () => new SyncError("relay_error", "The relay sent an unexpected answer.", { status: response.status }),
      );
    }
    const { error, serverTime } = parseError(response.body);
    const code = isErrorCode(error) ? error : "relay_error";
    if (code === "clock_skew" && isCount(serverTime) && !retriedClock) {
      this.#clockOffset = serverTime - this.#now();
      return this.#call(call, true);
    }
    throw new SyncError(code, `The relay refused the request (${response.status} ${code}).`, {
      status: response.status,
    });
  }

  async createVault(auth: DeviceAuth, vault: VaultCreation): Promise<void> {
    await this.#call({ method: "POST", path: vaultPath(auth), auth, body: vault, expect: isObject });
  }

  fetchRecovery(vaultId: string, recoveryAuthKey: string): Promise<RecoveryData> {
    return this.#call({
      method: "GET",
      path: `/v1/vaults/${id(vaultId)}/recovery`,
      headers: { "x-sync-recovery": recoveryAuthKey },
      expect: isRecoveryData,
    });
  }

  async registerDevice(auth: DeviceAuth, device: DeviceRecord, recoveryAuthKey?: string): Promise<void> {
    await this.#call({
      method: "POST",
      path: `${vaultPath(auth)}/devices`,
      auth,
      body: device,
      ...(recoveryAuthKey === undefined ? {} : { headers: { "x-sync-recovery": recoveryAuthKey } }),
      expect: isObject,
    });
  }

  listDevices(auth: DeviceAuth): Promise<{ epoch: number; devices: ListedDevice[] }> {
    return this.#call({
      method: "GET",
      path: `${vaultPath(auth)}/devices`,
      auth,
      expect: shape<{ epoch: number; devices: ListedDevice[] }>({ epoch: isCount, devices: arrayOf(isListedDevice) }),
    });
  }

  async revokeDevices(auth: DeviceAuth, rotation: KeyRotation): Promise<void> {
    await this.#call({ method: "POST", path: `${vaultPath(auth)}/rotate`, auth, body: rotation, expect: isObject });
  }

  async fetchKeyGrants(auth: DeviceAuth, sinceEpoch: number): Promise<WrappedGrant[]> {
    const { grants } = await this.#call({
      method: "GET",
      path: `${vaultPath(auth)}/keys?since=${sinceEpoch}`,
      auth,
      expect: shape<{ grants: WrappedGrant[] }>({ grants: arrayOf(isWrappedGrant) }),
    });
    return grants;
  }

  pushOps(auth: DeviceAuth, ops: readonly EncryptedOp[]): Promise<{ head: number }> {
    return this.#call({
      method: "POST",
      path: `${vaultPath(auth)}/ops`,
      auth,
      body: { ops },
      expect: shape<{ head: number }>({ head: isCount }),
    });
  }

  pullOps(
    auth: DeviceAuth,
    query: { since: number; apps: readonly SyncAppId[]; limit?: number },
  ): Promise<PullPage> {
    const search = `since=${query.since}&limit=${query.limit ?? 500}&apps=${query.apps.join(",")}`;
    return this.#call({ method: "GET", path: `${vaultPath(auth)}/ops?${search}`, auth, expect: isPullPage });
  }

  async putSnapshot(auth: DeviceAuth, snapshot: EncryptedSnapshot): Promise<void> {
    await this.#call({
      method: "PUT",
      path: `${vaultPath(auth)}/snapshots/${id(snapshot.appId)}`,
      auth,
      body: snapshot,
      expect: isObject,
    });
  }

  async fetchSnapshots(auth: DeviceAuth): Promise<EncryptedSnapshot[]> {
    const { snapshots } = await this.#call({
      method: "GET",
      path: `${vaultPath(auth)}/snapshots`,
      auth,
      expect: shape<{ snapshots: EncryptedSnapshot[] }>({ snapshots: arrayOf(isEncryptedSnapshot) }),
    });
    return snapshots;
  }

  async openPairing(auth: DeviceAuth, pairing: { pairingId: string; expiresAt: number }): Promise<void> {
    await this.#call({ method: "POST", path: "/v1/pairings", auth, body: pairing, expect: isObject });
  }

  async answerPairing(pairingId: string, response: PairingResponse): Promise<void> {
    await this.#call({ method: "POST", path: `${pairingPath(pairingId)}/response`, body: response, expect: isObject });
  }

  async fetchPairingResponse(auth: DeviceAuth, pairingId: string): Promise<PairingResponse | null> {
    const { response } = await this.#call({
      method: "GET",
      path: `${pairingPath(pairingId)}/response`,
      auth,
      expect: shape<{ response: PairingResponse | null }>({ response: nullable(isPairingResponse) }),
    });
    return response;
  }

  async approvePairing(auth: DeviceAuth, pairingId: string, approval: PairingApproval): Promise<void> {
    const path = `${pairingPath(pairingId)}/approval`;
    await this.#call({ method: "POST", path, auth, body: approval, expect: isObject });
  }

  async fetchPairingApproval(pairingId: string): Promise<PairingApproval | null> {
    const { approval } = await this.#call({
      method: "GET",
      path: `${pairingPath(pairingId)}/approval`,
      expect: shape<{ approval: PairingApproval | null }>({ approval: nullable(isPairingApproval) }),
    });
    return approval;
  }

  async closePairing(auth: DeviceAuth, pairingId: string): Promise<void> {
    await this.#call({ method: "DELETE", path: pairingPath(pairingId), auth, expect: isObject });
  }

  async putAccountBackup(auth: DeviceAuth, accessToken: string, backup: EncryptedAccountBackup): Promise<void> {
    await this.#call({
      method: "PUT",
      path: `${vaultPath(auth)}/account-backup`,
      auth,
      headers: { authorization: `Bearer ${accessToken}` },
      body: backup,
      expect: isObject,
    });
  }

  async fetchAccountBackup(accessToken: string): Promise<EncryptedAccountBackup | null> {
    const { backup } = await this.#call({
      method: "GET",
      path: "/v1/account-backup",
      headers: { authorization: `Bearer ${accessToken}` },
      expect: shape<{ backup: EncryptedAccountBackup | null }>({ backup: nullable(isEncryptedAccountBackup) }),
    });
    return backup;
  }
}

const vaultPath = (auth: DeviceAuth) => `/v1/vaults/${id(auth.vaultId)}`;
const pairingPath = (pairingId: string) => `/v1/pairings/${id(pairingId)}`;

function parseError(body: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(body);
    return isObject(value) ? value : {};
  } catch {
    return {};
  }
}
