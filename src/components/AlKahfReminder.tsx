"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useHasHydrated, useQuranStore } from "../lib/store";
import {
  getAlKahfDayKey,
  shouldShowAlKahfReminder,
  AL_KAHF_SURAH_NUMBER,
} from "../utils/alKahfReminder";

export function AlKahfReminder() {
  const hydrated = useHasHydrated();
  const dismissedDay = useQuranStore((state) => state.alKahfDismissedDay);
  const dismissAlKahf = useQuranStore((state) => state.dismissAlKahf);
  const [visible, setVisible] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (hydrated) setVisible(shouldShowAlKahfReminder(dismissedDay));
  }, [hydrated, dismissedDay]);

  // A modal that traps focus: focus the primary action on open, keep Tab
  // inside, and let Escape dismiss like the backdrop click does.
  useEffect(() => {
    if (!visible) return;
    const dialog = dialogRef.current;
    dialog?.querySelector("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismissAlKahf(getAlKahfDayKey());
        setVisible(false);
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>("button"));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [visible, dismissAlKahf]);

  if (!visible) return null;

  const dismiss = () => {
    dismissAlKahf(getAlKahfDayKey());
    setVisible(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-6">
      <button
        type="button"
        aria-label="Tutup pengingat"
        tabIndex={-1}
        onClick={dismiss}
        className="absolute inset-0 bg-black/60"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="alkahf-title"
        className="relative w-full max-w-md rounded-sm border-[3px] border-double border-gold/70 bg-base p-5"
      >
        <p className="label-caps text-primary">Malam Jumat / Jumat</p>
        <h2 id="alkahf-title" className="mt-2 font-display text-xl font-bold text-text">
          Baca Surah Al-Kahf
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          Ada riwayat bahwa siapa yang membaca Surah Al-Kahf pada hari Jumat akan diberi cahaya di
          antara dua Jumat. Banyak yang memulainya sejak malam Jumat (Kamis malam).
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            aria-label="Buka Surah Al-Kahf"
            onClick={() => {
              dismiss();
              router.push(`/surah/${AL_KAHF_SURAH_NUMBER}/`);
            }}
            className="motion-fade h-11 rounded-sm bg-primary text-sm font-bold text-on-primary hover:opacity-90"
          >
            Baca Al-Kahf
          </button>
          <button
            type="button"
            aria-label="Tutup pengingat"
            onClick={dismiss}
            className="motion-fade h-11 rounded-sm border border-border text-sm font-semibold text-muted hover:text-text"
          >
            Nanti saja
          </button>
        </div>
      </div>
    </div>
  );
}
