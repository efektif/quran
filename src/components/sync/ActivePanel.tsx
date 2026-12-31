"use client";

import { useState } from "react";

import { SURAH_INDEX } from "../../data/surah-index";
import { currentKhatamView } from "../../lib/khatam";
import { useQuranStore } from "../../lib/store";
import { requireSync, syncNow } from "../../lib/syncClient";
import { syncCodeMessage } from "../../lib/syncMessages";
import { syncLabel, syncSettings, useSyncStore, type SyncCategory } from "../../lib/syncSettings";
import { AccountSection } from "./AccountSection";
import { DevicesSection } from "./DevicesSection";
import { LocalSyncTime } from "./LocalSyncTime";
import { PairingHost } from "./PairingHost";
import { RecoveryPhraseSection } from "./RecoveryPhraseSection";
import { RelaySection } from "./RelaySection";
import { SendSection } from "./SendSection";
import { ConfirmButton, ErrorText, secondaryButton, Section, useAction } from "./ui";

const COUNT_FORMAT = new Intl.NumberFormat("id-ID");

export function ActivePanel() {
  const revoked = useSyncStore((store) => store.state?.status === "revoked");
  const isFull = useSyncStore((store) => store.state?.access === "full");
  return (
    <>
      <StatusSection />
      {revoked ? null : (
        <>
          {isFull ? <RecoveryPhraseSection /> : null}
          {isFull ? <PairingHost /> : null}
          <SendSection />
          <DevicesSection canRevoke={isFull} />
          <CategoriesSection />
          <KhatamSection />
          {isFull ? <AccountSection /> : null}
          <RelaySection active />
        </>
      )}
      <LeaveSection />
    </>
  );
}

function StatusSection() {
  const store = useSyncStore();
  const { state } = store;
  if (state === null) return null;
  const { lastError, lastSyncedAt, pendingChanges, status, syncing } = state;
  return (
    <section
      aria-label="Status sinkronisasi"
      className="rounded-sm border-[3px] border-double border-gold/70 bg-primary-soft p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted">{state.deviceName}</p>
          <p role="status" className="font-display text-lg font-bold text-primary">
            {syncLabel(store)}
          </p>
          <p className="text-xs leading-5 text-muted">
            {lastSyncedAt === null ? (
              "Belum pernah tersinkron"
            ) : (
              <>
                Terakhir <LocalSyncTime timestamp={lastSyncedAt} showTime />
              </>
            )}
            {pendingChanges > 0 ? ` · ${pendingChanges} perubahan menunggu` : null}
          </p>
        </div>
        {status === "ready" ? (
          <button
            type="button"
            disabled={syncing}
            onClick={() => void syncNow()}
            className={secondaryButton}
          >
            Sinkronkan sekarang
          </button>
        ) : null}
      </div>
      {status === "revoked" || lastError !== null ? (
        <div className="mt-2">
          <ErrorText>{syncCodeMessage(lastError ?? "device_revoked")}</ErrorText>
        </div>
      ) : null}
    </section>
  );
}

const CATEGORY_LABELS: readonly { id: SyncCategory; label: string; detail: string }[] = [
  { id: "bookmarks", label: "Bookmark", detail: "Ayat yang kamu simpan" },
  {
    id: "progress",
    label: "Progres baca",
    detail: "Posisi terakhir, ayat yang sudah dibaca, dan rencana khatam",
  },
  { id: "settings", label: "Pengaturan", detail: "Tema, terjemahan, mode baca, dan metode sholat" },
  {
    id: "notes",
    label: "Catatan & tag",
    detail: "Catatan pribadi dan tag ayat, terenkripsi. Mati sampai kamu nyalakan.",
  },
  {
    id: "review",
    label: "Jadwal Murajaah",
    detail: "Jadwal dan progres hafalan harian, terenkripsi. Mati sampai kamu nyalakan.",
  },
];

function CategoriesSection() {
  const [categories, setCategories] = useState(() => syncSettings.get().categories);
  const { error, run } = useAction();

  const toggle = (id: SyncCategory, enabled: boolean) =>
    run(async () => {
      const done = requireSync().setCategory(id, enabled);
      setCategories(syncSettings.get().categories);
      await done;
      void syncNow();
    });

  return (
    <Section
      title="Yang disinkronkan"
      description="Berlaku untuk perangkat ini. Data yang sudah terkirim tetap ada di perangkat lain."
    >
      <div className="flex flex-col">
        {CATEGORY_LABELS.map(({ id, label, detail }) => (
          <label key={id} className="flex min-h-12 cursor-pointer items-center gap-3 py-1">
            <input
              type="checkbox"
              checked={categories[id]}
              onChange={(event) => void toggle(id, event.target.checked)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span>
              <span className="block text-sm font-semibold text-text">{label}</span>
              <span className="block text-xs text-muted">{detail}</span>
            </span>
          </label>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

function KhatamSection() {
  const khatams = useQuranStore((state) => state.khatams);
  const startKhatam = useQuranStore((state) => state.startKhatam);
  const view = currentKhatamView(khatams);
  const furthest = view?.furthestProgress;
  return (
    <Section
      title={`Progres khatam${view ? ` ke-${view.khatam}` : ""}`}
      description="Kembali ke ayat sebelumnya tidak mengurangi progres ini."
    >
      <p className="text-sm text-text">
        {COUNT_FORMAT.format(view?.ayahsRead ?? 0)} dari 6.236 ayat dibaca
        {furthest
          ? ` · terjauh ${SURAH_INDEX[furthest.surah - 1].englishName} ayat ${furthest.ayah}`
          : null}
      </p>
      {view !== null && view.ayahsRead > 0 ? (
        <div className="mt-3">
          <ConfirmButton
            label="Mulai khatam baru"
            question={`Mulai khatam ke-${view.khatam + 1} di semua perangkat? Hitungannya mulai lagi dari nol.`}
            confirmLabel="Mulai baru"
            onConfirm={startKhatam}
          />
        </div>
      ) : null}
    </Section>
  );
}

function LeaveSection() {
  const { busy, error, run } = useAction();
  return (
    <Section
      title="Hentikan di perangkat ini"
      description="Bookmark dan progres tetap tersimpan di sini, tetapi tidak lagi ikut perangkat lain."
    >
      <ConfirmButton
        label="Hentikan sinkronisasi"
        question="Hentikan sinkronisasi di perangkat ini? Jika ini satu-satunya perangkat, kamu butuh frasa pemulihan atau cadangan untuk membuka datanya lagi."
        confirmLabel="Hentikan"
        busy={busy}
        onConfirm={() =>
          void run(async () => {
            await requireSync().leave();
            useSyncStore.setState({ recoveryPhrase: null });
          })
        }
      />
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}
