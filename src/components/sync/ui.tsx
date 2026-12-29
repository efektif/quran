"use client";

import { useCallback, useState, type ReactNode } from "react";

import { syncErrorMessage, type SyncMessages } from "../../lib/syncMessages";

export const primaryButton =
  "motion-fade min-h-11 rounded-sm bg-primary px-4 text-sm font-bold text-on-primary hover:opacity-90 disabled:opacity-50";
export const secondaryButton =
  "motion-fade min-h-11 rounded-sm border border-border bg-base px-3 text-sm font-semibold text-text hover:border-primary disabled:opacity-50";
export const dangerButton =
  "motion-fade min-h-11 rounded-sm border border-danger bg-base px-3 text-sm font-semibold text-danger hover:bg-surface disabled:opacity-50";
export const inputClass =
  "w-full rounded-sm border border-border bg-canvas px-3 text-base text-text placeholder:text-muted sm:text-sm";

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <section aria-label={title} className="rounded-sm border border-border bg-base p-4">
      <h2 className="font-display text-base font-bold text-text">{title}</h2>
      {description ? <p className="mt-1 text-sm leading-6 text-muted">{description}</p> : null}
      {children ? <div className="mt-3">{children}</div> : null}
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-text">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs leading-5 text-muted">{hint}</span> : null}
    </label>
  );
}

export function ErrorText({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="text-sm leading-6 text-danger">
      {children}
    </p>
  ) : null;
}

/** One async action at a time, with its error as a readable message. Pass constant `messages`. */
export function useAction(messages?: SyncMessages) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (action: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (cause) {
        setError(syncErrorMessage(cause, messages));
      } finally {
        setBusy(false);
      }
    },
    [messages],
  );
  return { busy, error, run };
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult("done");
    } catch {
      setResult("failed");
    }
  };
  return (
    <button type="button" onClick={copy} className={secondaryButton}>
      <span aria-live="polite">
        {result === "done" ? "Tersalin" : result === "failed" ? "Gagal menyalin" : label}
      </span>
    </button>
  );
}

/** Asks once more in place, for actions that cannot be undone. */
export function ConfirmButton({
  label,
  question,
  confirmLabel,
  busy = false,
  onConfirm,
  accessibleLabel,
}: {
  label: string;
  question: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  accessibleLabel?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        disabled={busy}
        aria-label={accessibleLabel}
        onClick={() => setAsking(true)}
        className={secondaryButton}
      >
        {label}
      </button>
    );
  }
  return (
    <div role="group" aria-label={question} className="rounded-sm border border-danger p-3">
      <p className="text-sm leading-6 text-text">{question}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {/* The safe answer takes the focus the first button just lost. */}
        <button
          type="button"
          autoFocus
          onClick={() => setAsking(false)}
          className={secondaryButton}
        >
          Batal
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
          className={dangerButton}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

export function downloadText(filename: string, content: string, type = "text/plain"): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Some browsers start reading the blob only after this handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SasCode({ sas }: { sas: string }) {
  return (
    <p
      aria-label={`Kode verifikasi ${sas.split("").join(" ")}`}
      className="my-3 rounded-sm border-[3px] border-double border-gold/70 bg-primary-soft py-3 text-center font-display text-3xl font-bold tracking-widest text-text tabular-nums"
    >
      {sas.slice(0, 3)} {sas.slice(3)}
    </p>
  );
}

/** "Chrome di Android": enough to recognise a device in the list. */
export function defaultDeviceName(): string {
  const agent = navigator.userAgent;
  const pick = (names: readonly (readonly [RegExp, string])[], fallback: string) =>
    names.find(([pattern]) => pattern.test(agent))?.[1] ?? fallback;
  const browser = pick(
    [
      [/Edg/, "Edge"],
      [/Firefox|FxiOS/, "Firefox"],
      [/Chrome|CriOS/, "Chrome"],
      [/Safari/, "Safari"],
    ],
    "Browser",
  );
  const system = pick(
    [
      [/iPhone/, "iPhone"],
      [/iPad/, "iPad"],
      [/Android/, "Android"],
      [/Windows/, "Windows"],
      [/Mac/, "Mac"],
      [/Linux/, "Linux"],
    ],
    "perangkat ini",
  );
  return `${browser} di ${system}`;
}
