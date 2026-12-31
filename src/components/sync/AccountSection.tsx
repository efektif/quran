"use client";

import { useState, type FormEvent } from "react";

import { MIN_PASSPHRASE_LENGTH } from "../../../vendor/@efektif/sync";
import { downloadText } from "../../lib/downloadText";
import { requireSync } from "../../lib/syncClient";
import { useSyncStore } from "../../lib/syncSettings";
import { ErrorText, Field, inputClass, secondaryButton, Section, useAction } from "./ui";

const MESSAGES = {
  invalid_input: `Passphrase minimal ${MIN_PASSPHRASE_LENGTH} karakter, tanpa menghitung spasi di awal dan akhir.`,
};

/**
 * Encrypted copy of the recovery phrase for an Efektif Account. There is no
 * account sign-in here yet, so the envelope is handed over as a file.
 */
export function AccountSection() {
  const account = useSyncStore((store) => store.state?.account ?? null);
  const knownPhrase = useSyncStore((store) => store.recoveryPhrase);
  const [email, setEmail] = useState(account?.email ?? "");
  const [phrase, setPhrase] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [repeated, setRepeated] = useState("");
  const [backup, setBackup] = useState<string | null>(null);
  const { busy, error, run } = useAction(MESSAGES);
  const mismatch = repeated !== "" && repeated !== passphrase;

  const save = (content: string) =>
    downloadText("cadangan-efektif-sync.json", content, "application/json");

  const link = (event: FormEvent) => {
    event.preventDefault();
    if (repeated !== passphrase) return;
    void run(async () => {
      const result = await requireSync().linkAccount({
        email: email.trim(),
        passphrase,
        recoveryPhrase: knownPhrase ?? phrase,
      });
      const content = JSON.stringify(result.backup, null, 2);
      setBackup(content);
      save(content);
      setPhrase("");
      setPassphrase("");
      setRepeated("");
    });
  };

  return (
    <Section
      title="Hubungkan ke Akun Efektif"
      description="Opsional. Membuat cadangan frasa pemulihan yang dikunci dengan passphrase-mu, tanpa memindahkan data. Unggah otomatis ke akun belum tersedia, jadi simpan berkasnya sendiri."
    >
      {account ? (
        <p className="mb-3 text-sm text-text">
          Cadangan sudah dibuat untuk <strong>{account.email ?? account.accountId}</strong>.
        </p>
      ) : null}
      {backup === null ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">
            {account ? "Buat cadangan baru" : "Buat cadangan terenkripsi"}
          </summary>
          <form onSubmit={link} className="mt-2 flex flex-col gap-3">
            <Field label="Email Akun Efektif">
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className={`${inputClass} h-11`}
              />
            </Field>
            {knownPhrase === null ? (
              <Field label="Frasa pemulihan (24 kata)">
                <textarea
                  required
                  rows={3}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={phrase}
                  onChange={(event) => setPhrase(event.target.value)}
                  className={`${inputClass} py-2`}
                />
              </Field>
            ) : null}
            <Field
              label="Passphrase baru"
              hint={`Minimal ${MIN_PASSPHRASE_LENGTH} karakter. Jangan pakai kata sandi akunmu. Tanpa passphrase ini cadangan tidak bisa dibuka.`}
            >
              <input
                type="password"
                required
                minLength={MIN_PASSPHRASE_LENGTH}
                autoComplete="new-password"
                value={passphrase}
                onChange={(event) => setPassphrase(event.target.value)}
                className={`${inputClass} h-11`}
              />
            </Field>
            <Field label="Ulangi passphrase">
              <input
                type="password"
                required
                autoComplete="new-password"
                aria-invalid={mismatch}
                value={repeated}
                onChange={(event) => setRepeated(event.target.value)}
                className={`${inputClass} h-11`}
              />
            </Field>
            <ErrorText>{mismatch ? "Passphrase belum sama." : error}</ErrorText>
            <button type="submit" disabled={busy || mismatch} className={secondaryButton}>
              {busy ? "Mengenkripsi…" : "Buat dan unduh cadangan"}
            </button>
          </form>
        </details>
      ) : (
        <button type="button" onClick={() => save(backup)} className={secondaryButton}>
          Unduh cadangan lagi
        </button>
      )}
    </Section>
  );
}
