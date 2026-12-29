"use client";

import { useState, type FormEvent } from "react";

import { changeRelay } from "../../lib/syncClient";
import { DEFAULT_RELAY_URL, effectiveRelayUrl, syncSettings } from "../../lib/syncSettings";
import { ErrorText, Field, inputClass, secondaryButton, useAction } from "./ui";

const MESSAGES = {
  invalid_input: "Alamat tidak valid. Alamat harus memakai https:// tanpa tanda ? atau #.",
};

export function RelaySection({
  initiallyOpen = false,
  active = false,
}: {
  initiallyOpen?: boolean;
  active?: boolean;
}) {
  const [url, setUrl] = useState(() => effectiveRelayUrl(syncSettings.get()) ?? "");
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction(MESSAGES);

  const save = (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const next = url.trim();
    void run(async () => {
      await changeRelay(next === "" || next === DEFAULT_RELAY_URL ? null : next);
      setUrl(effectiveRelayUrl(syncSettings.get()) ?? "");
      setSaved(true);
    });
  };

  return (
    <details open={initiallyOpen} className="rounded-sm border border-border bg-base p-4">
      <summary className="min-h-6 cursor-pointer font-display text-base font-bold text-text">
        Server sinkronisasi
      </summary>
      <form onSubmit={save} className="mt-3 flex flex-col gap-3">
        <Field
          label="Alamat server"
          hint={
            active
              ? "Ganti hanya jika servermu pindah alamat. Alamat baru harus sudah memuat data yang sama."
              : "Server hanya menyimpan data yang sudah terenkripsi. Kamu bisa memakai server milik sendiri; semua perangkat harus memakai alamat yang sama."
          }
        >
          <input
            // Not type="url": its built-in message is in the browser's language and
            // accepts http://, which the relay client refuses.
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            required={DEFAULT_RELAY_URL === null}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={DEFAULT_RELAY_URL ?? "https://sync.contoh.id"}
            className={`${inputClass} h-11`}
          />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy} className={secondaryButton}>
            {busy ? "Memeriksa…" : "Simpan alamat"}
          </button>
          <span role="status" className="text-sm text-muted">
            {saved ? "Tersimpan" : ""}
          </span>
        </div>
      </form>
    </details>
  );
}
