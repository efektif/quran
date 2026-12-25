"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useHasHydrated, useQuranStore } from "../lib/store";
import {
  getAlKahfDayKey,
  shouldShowAlKahfReminder,
  AL_KAHF_SURAH_NUMBER,
} from "../utils/alKahfReminder";
import { CloseIcon } from "./icons";

/**
 * Non-modal reminder docked to the bottom of the home page: it neither blocks
 * the surah list nor shifts it, and stays closed for the day once dismissed.
 */
export function AlKahfReminder() {
  const hydrated = useHasHydrated();
  const dismissedDay = useQuranStore((state) => state.alKahfDismissedDay);
  const dismissAlKahf = useQuranStore((state) => state.dismissAlKahf);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (hydrated) setVisible(shouldShowAlKahfReminder(dismissedDay));
  }, [hydrated, dismissedDay]);

  if (!visible) return null;

  const dismiss = () => dismissAlKahf(getAlKahfDayKey());

  return (
    <aside
      aria-labelledby="alkahf-title"
      className="fixed inset-x-0 bottom-0 z-30 border-t-[3px] border-double border-gold/70 bg-base"
    >
      <div className="mx-auto w-full max-w-3xl px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="alkahf-title" className="font-display text-base font-bold text-text">
            Baca Surah Al-Kahf hari Jumat
          </h2>
          <button
            type="button"
            aria-label="Tutup pengingat"
            onClick={dismiss}
            className="motion-fade -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-surface hover:text-text"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <p className="flex-1 text-sm leading-6 text-muted">
            Ada riwayat bahwa siapa yang membaca Surah Al-Kahf pada hari Jumat akan diberi cahaya di
            antara dua Jumat. Banyak yang memulainya sejak malam Jumat (Kamis malam).
          </p>
          <Link
            href={`/surah/${AL_KAHF_SURAH_NUMBER}/`}
            onClick={dismiss}
            className="motion-fade flex min-h-11 shrink-0 items-center justify-center rounded-sm bg-primary px-4 text-sm font-bold text-on-primary hover:opacity-90"
          >
            Baca Al-Kahf
          </Link>
        </div>
      </div>
    </aside>
  );
}
