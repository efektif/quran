"use client";

import { useEffect, useRef, useState } from "react";

import { SyncError, type PairingOffer, type PairingRequest } from "../../../vendor/@efektif/sync";
import { pairingLink, requireSync } from "../../lib/syncClient";
import { syncErrorMessage } from "../../lib/syncMessages";
import { QrCode } from "./QrCode";
import {
  CopyButton,
  dangerButton,
  ErrorText,
  primaryButton,
  SasCode,
  secondaryButton,
  Section,
  useAction,
} from "./ui";

type Step =
  | { kind: "idle"; note?: string }
  | { kind: "offer"; offer: PairingOffer }
  | { kind: "confirm"; request: PairingRequest };

/** The side that already syncs: shows a code, then lets the new device in. */
export function PairingHost() {
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const waiting = useRef<AbortController | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => () => waiting.current?.abort(), []);

  const invite = () =>
    run(async () => {
      const { engine } = requireSync();
      const offer = await engine.createPairingInvite();
      const controller = new AbortController();
      waiting.current = controller;
      setStep({ kind: "offer", offer });
      // Not awaited: the buttons have to work while the code is on screen.
      engine.waitForPairingRequest(offer.pairingId, { signal: controller.signal }).then(
        (request) => setStep({ kind: "confirm", request }),
        (cause: unknown) => {
          if (!controller.signal.aborted) setStep({ kind: "idle", note: syncErrorMessage(cause) });
        },
      );
    });

  const cancel = (pairingId: string, note?: string) => {
    waiting.current?.abort();
    setStep({ kind: "idle", note });
    // The code expires by itself if the relay cannot be told.
    requireSync()
      .engine.rejectPairing(pairingId)
      .catch(() => undefined);
  };

  const approve = (request: PairingRequest) =>
    run(async () => {
      const { engine } = requireSync();
      try {
        await engine.approvePairing(request);
      } catch (cause) {
        // Only an unreachable relay is worth another try with the same request.
        if (!(cause instanceof SyncError && cause.code === "network")) {
          setStep({ kind: "idle" });
        }
        throw cause;
      }
      setStep({ kind: "idle", note: `${request.deviceName} sudah terhubung.` });
      // Spares the new device from replaying every change; it works without.
      engine.uploadSnapshot("quran").catch(() => undefined);
    });

  return (
    <Section
      title="Tambah perangkat"
      description="Pindai kode dengan kamera perangkat baru, atau salin kodenya ke halaman Sync & Perangkat di sana."
    >
      {step.kind === "idle" ? (
        <div className="flex flex-col items-start gap-3">
          <p role="status" className="text-sm text-text empty:hidden">
            {step.note}
          </p>
          <ErrorText>{error}</ErrorText>
          <button
            type="button"
            disabled={busy}
            onClick={() => void invite()}
            className={secondaryButton}
          >
            {busy ? "Membuat kode…" : "Buat kode"}
          </button>
        </div>
      ) : null}

      {step.kind === "offer" ? (
        <div className="flex flex-col gap-3">
          <QrCode value={pairingLink(step.offer.qrPayload)} label="Kode QR untuk perangkat baru" />
          <p className="text-center text-sm text-muted">
            Berlaku <Countdown until={step.offer.expiresAt} /> detik lagi. Jangan bagikan ke orang
            lain.
          </p>
          <textarea
            readOnly
            rows={4}
            aria-label="Kode penghubung"
            value={step.offer.qrPayload}
            onFocus={(event) => event.target.select()}
            className="w-full rounded-sm border border-border bg-canvas px-3 py-2 font-mono text-xs break-all text-text"
          />
          <div className="flex flex-wrap gap-2">
            <CopyButton text={step.offer.qrPayload} label="Salin kode" />
            <button
              type="button"
              onClick={() => cancel(step.offer.pairingId)}
              className={secondaryButton}
            >
              Batalkan
            </button>
          </div>
        </div>
      ) : null}

      {step.kind === "confirm" ? (
        <div>
          <p role="status" className="text-sm leading-6 text-text">
            <strong>{step.request.deviceName}</strong> ingin terhubung. Setujui hanya jika perangkat
            itu menampilkan enam angka yang sama.
          </p>
          <SasCode sas={step.request.sas} />
          <ErrorText>{error}</ErrorText>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void approve(step.request)}
              className={primaryButton}
            >
              {busy ? "Menyetujui…" : "Setujui"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => cancel(step.request.pairingId, "Permintaan ditolak.")}
              className={dangerButton}
            >
              Tolak
            </button>
          </div>
        </div>
      ) : null}
    </Section>
  );
}

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  return <span className="tabular-nums">{Math.max(0, Math.ceil((until - now) / 1000))}</span>;
}
