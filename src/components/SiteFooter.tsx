"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

import {
  isSupportAvailable,
  SUPPORT_OPEN_EVENT,
  SUPPORT_PITI_URL,
  SUPPORT_TELEGRAM_URL,
} from "../lib/support";

/**
 * A click on the backdrop targets the dialog element itself. Pointer-only extra:
 * the native dialog already closes on Escape and has a "Tutup" button.
 */
function closeOnBackdropClick(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  const onClick = (event: MouseEvent) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.addEventListener("click", onClick);
  return () => dialog.removeEventListener("click", onClick);
}

/** Quiet footer for the non-reading pages; never rendered next to ayat. */
export function SiteFooter() {
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const attachDialog = useCallback((dialog: HTMLDialogElement | null) => {
    dialogRef.current = dialog;
    const detach = closeOnBackdropClick(dialog);
    return () => {
      detach?.();
      dialogRef.current = null;
    };
  }, []);

  useEffect(() => {
    const open = () => dialogRef.current?.showModal();
    window.addEventListener(SUPPORT_OPEN_EVENT, open);
    return () => window.removeEventListener(SUPPORT_OPEN_EVENT, open);
  }, []);

  if (!isSupportAvailable(pathname)) return null;

  const close = () => dialogRef.current?.close();

  return (
    <footer className="mx-auto w-full max-w-3xl px-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border pt-4 text-sm text-muted">
        <p>Gratis dan tanpa iklan.</p>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => dialogRef.current?.showModal()}
          className="motion-fade min-h-11 rounded-sm font-medium underline underline-offset-4 hover:text-text"
        >
          Dukung infrastruktur
        </button>
      </div>

      <dialog
        ref={attachDialog}
        aria-labelledby="support-title"
        className="mx-auto mt-auto mb-0 w-full max-w-md rounded-t-sm border border-border bg-base p-0 text-text sm:mb-auto sm:rounded-sm"
      >
        <div className="p-5">
          <h2 id="support-title" className="font-display text-xl font-bold">
            Sedekah infrastruktur
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Seluruh bacaan tetap gratis dan terbuka untuk semua. Jika berkenan, kamu bisa ikut
            membantu biaya operasional aplikasi ini. Sepenuhnya sukarela.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            {SUPPORT_PITI_URL ? (
              <SupportLink
                href={SUPPORT_PITI_URL}
                title="QRIS atau Virtual Account"
                detail="Lewat Piti.id"
              />
            ) : null}
            <SupportLink
              href={SUPPORT_TELEGRAM_URL}
              title="Hubungi lewat Telegram"
              detail="Konfirmasi manual"
            />
            <button
              type="button"
              onClick={close}
              className="motion-fade min-h-11 rounded-sm text-sm font-semibold text-muted hover:text-text"
            >
              Tutup
            </button>
          </div>
        </div>
      </dialog>
    </footer>
  );
}

function SupportLink({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="motion-fade flex min-h-14 items-center justify-between gap-3 rounded-sm border border-border px-4 py-2 hover:border-primary"
    >
      <span>
        <span className="block text-sm font-semibold text-text">{title}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
      <span className="text-muted" aria-hidden>
        ↗
      </span>
      <span className="sr-only">(membuka tab baru)</span>
    </a>
  );
}
