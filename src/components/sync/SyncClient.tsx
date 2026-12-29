"use client";

import { useEffect } from "react";

import { useHasHydrated } from "../../lib/store";
import { startSync } from "../../lib/syncClient";
import { useSyncStore } from "../../lib/syncSettings";
import { ActivePanel } from "./ActivePanel";
import { RelaySection } from "./RelaySection";
import { SetupPanel } from "./SetupPanel";
import { secondaryButton } from "./ui";

export function SyncClient() {
  const hydrated = useHasHydrated();

  // Sync reads the store, so it must not start before the saved state is in.
  useEffect(() => {
    if (hydrated) void startSync();
  }, [hydrated]);

  return (
    <div className="py-6">
      <h1 className="font-display text-2xl font-bold text-text">Sync &amp; Perangkat</h1>
      <div className="mt-4 flex flex-col gap-4">
        <SyncBody />
      </div>
    </div>
  );
}

function SyncBody() {
  const phase = useSyncStore((store) => store.phase);
  const status = useSyncStore((store) => store.state?.status);

  switch (phase) {
    case "idle":
    case "loading":
      return (
        <p className="text-sm text-muted" role="status">
          Memuat…
        </p>
      );
    case "unsupported":
      return (
        <Notice>
          Browser ini tidak mendukung enkripsi yang dibutuhkan. Buka lewat https:// di browser yang
          lebih baru. Bacaanmu tetap tersimpan di perangkat ini.
        </Notice>
      );
    case "other-tab":
      return (
        <Notice>
          Sinkronisasi sedang dijalankan tab lain dan mencakup tab ini juga. Untuk mengaturnya, buka
          tab itu, atau tutup supaya tab ini mengambil alih.
        </Notice>
      );
    case "failed":
      return (
        <Notice>
          <span className="block">
            Sinkronisasi gagal dimulai karena penyimpanan browser tidak bisa dibuka. Bacaanmu tetap
            tersimpan di perangkat ini.
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className={`${secondaryButton} mt-3`}
          >
            Muat ulang
          </button>
        </Notice>
      );
    case "no-relay":
      return (
        <>
          <SetupPanel relayMissing />
          <RelaySection initiallyOpen />
        </>
      );
    case "ready":
      if (status !== "uninitialized") return <ActivePanel />;
      return (
        <>
          <SetupPanel />
          <RelaySection />
        </>
      );
  }
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-sm border border-border bg-base p-4 text-sm leading-6 text-text">
      {children}
    </div>
  );
}
