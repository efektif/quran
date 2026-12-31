"use client";

import { useCallback, useEffect, useState } from "react";

import type { SyncedDevice } from "../../../vendor/@efektif/sync";
import { requireSync } from "../../lib/syncClient";
import { useSyncStore } from "../../lib/syncSettings";
import { LocalSyncTime } from "./LocalSyncTime";
import { ConfirmButton, ErrorText, secondaryButton, Section, useAction } from "./ui";

export function DevicesSection({ canRevoke }: { canRevoke: boolean }) {
  const [devices, setDevices] = useState<SyncedDevice[] | null>(null);
  // Every sync is a chance that someone joined or was removed elsewhere.
  const lastSyncedAt = useSyncStore((store) => store.state?.lastSyncedAt);
  const { busy, error, run } = useAction();

  const load = useCallback(async () => {
    const all = await requireSync().engine.listDevices();
    setDevices(all.filter((device) => device.revokedAt === null));
  }, []);

  useEffect(() => {
    void run(load);
  }, [lastSyncedAt, load, run]);

  const revoke = (deviceId: string) =>
    run(async () => {
      await requireSync().engine.revokeDevice(deviceId);
      await load();
    });

  return (
    <Section title="Perangkat terhubung">
      {devices === null && error === null ? (
        <p role="status" className="text-sm text-muted">
          Memuat perangkat…
        </p>
      ) : null}
      <ul className="divide-y divide-border">
        {devices?.map((device) => {
          const name = device.name ?? "Perangkat tanpa nama";
          return (
            <li
              key={device.deviceId}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold break-words text-text">{name}</span>
                <span className="block text-xs text-muted">
                  {device.current ? (
                    "Perangkat ini"
                  ) : (
                    <>
                      Ditambahkan <LocalSyncTime timestamp={device.createdAt} />
                    </>
                  )}
                  {device.verified === false ? " · tidak dikenali, sebaiknya dicabut" : null}
                </span>
              </span>
              {canRevoke && !device.current ? (
                <ConfirmButton
                  label="Cabut akses"
                  accessibleLabel={`Cabut akses ${name}`}
                  question={`Cabut akses ${name}? Perangkat itu tidak menerima data baru, tetapi menyimpan yang sudah diunduh. Jika pemegangnya tahu frasa pemulihanmu, buat sinkronisasi baru.`}
                  confirmLabel="Cabut"
                  busy={busy}
                  onConfirm={() => void revoke(device.deviceId)}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {error === null ? null : (
        <div className="mt-2 flex flex-col items-start gap-2">
          <ErrorText>{error}</ErrorText>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(load)}
            className={secondaryButton}
          >
            Muat ulang daftar
          </button>
        </div>
      )}
    </Section>
  );
}
