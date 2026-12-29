import { randomId, sha256, toHex, utf8 } from "../bytes.ts";
import { signText, verifyText } from "../crypto/keys.ts";
import type { DeviceAuth } from "./types.ts";

export type RelayRequest = {
  readonly method: string;
  /** Relative to the relay root, with query: `/v1/...`. */
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};
export type RelayResponse = {
  readonly status: number;
  readonly body: string;
  readonly headers?: Readonly<Record<string, string>>;
};

const signingText = async (method: string, path: string, body: string, timestamp: string, nonce: string) =>
  [method, path, toHex(await sha256(utf8(body))), timestamp, nonce].join("\n");

/**
 * The vault and device headers are not signed themselves, but they pick the
 * public key the signature is checked against, and keys are unique per device.
 */
export async function signRequest(
  request: Pick<RelayRequest, "method" | "path" | "body">,
  auth: DeviceAuth,
  now: number,
): Promise<Record<string, string>> {
  const timestamp = String(Math.floor(now));
  const nonce = randomId();
  const text = await signingText(request.method, request.path, request.body, timestamp, nonce);
  return {
    "x-sync-vault": auth.vaultId,
    "x-sync-device": auth.deviceId,
    "x-sync-timestamp": timestamp,
    "x-sync-nonce": nonce,
    "x-sync-signature": await signText(auth.signingKey, text),
  };
}

export async function verifyRequest(request: RelayRequest, publicKey: CryptoKey): Promise<boolean> {
  const { headers } = request;
  const text = await signingText(
    request.method,
    request.path,
    request.body,
    headers["x-sync-timestamp"] ?? "",
    headers["x-sync-nonce"] ?? "",
  );
  return verifyText(publicKey, text, headers["x-sync-signature"] ?? "");
}
