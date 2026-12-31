"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import {
  isEncryptedAccountBackup,
  SyncError,
  type PairingJoin,
} from "../../../vendor/@efektif/sync";
import { defaultDeviceName } from "../../lib/deviceName";
import { foreignRelay, readPairingCode, requireSync, syncNow } from "../../lib/syncClient";
import { useSyncStore } from "../../lib/syncSettings";
import { Tabs } from "../Tabs";
import {
  ErrorText,
  Field,
  inputClass,
  primaryButton,
  SasCode,
  secondaryButton,
  useAction,
} from "./ui";

/** Comparing six digits on two devices; matches the relay's approval window. */
const APPROVAL_TIMEOUT_MS = 6 * 60_000;

export function SetupPanel({ relayMissing = false }: { relayMissing?: boolean }) {
  const [mode, setMode] = useState<"intro" | "create" | "join">("intro");
  const [linkedCode, setLinkedCode] = useState<string | null>(null);

  // A scanned QR code opens this page with the pairing code in the fragment.
  useEffect(() => {
    const takeCode = () => {
      const code = readPairingCode(window.location.hash);
      if (code === null) return;
      window.history.replaceState(null, "", window.location.pathname);
      setLinkedCode(code);
      setMode("join");
    };
    takeCode();
    window.addEventListener("hashchange", takeCode);
    return () => window.removeEventListener("hashchange", takeCode);
  }, []);

  return (
    <section
      aria-label="Mulai sinkronisasi"
      className="rounded-sm border-[3px] border-double border-gold/70 bg-base p-4"
    >
      <h2 className="font-display text-lg font-bold text-text">
        Data kamu, di semua perangkatmu. Tanpa perlu daftar.
      </h2>
      <p className="mt-1 text-sm leading-6 text-muted">
        Bookmark, posisi baca, progres khatam, dan pengaturan dienkripsi di perangkat ini sebelum
        dikirim. Server sinkronisasi tidak bisa membacanya.
      </p>
      {relayMissing ? (
        <p className="mt-3 text-sm leading-6 text-text">
          {linkedCode
            ? "Isi alamat server yang sama dengan perangkat lamamu di bawah, lalu buat kode baru di sana."
            : "Isi alamat server sinkronisasi di bawah untuk mulai. Sampai saat itu semuanya tetap tersimpan di perangkat ini saja."}
        </p>
      ) : null}

      {mode === "intro" || relayMissing ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={relayMissing}
            onClick={() => setMode("create")}
            className={primaryButton}
          >
            Mulai sinkronisasi
          </button>
          <button
            type="button"
            disabled={relayMissing}
            onClick={() => setMode("join")}
            className={secondaryButton}
          >
            Hubungkan perangkat
          </button>
        </div>
      ) : (
        <div className="mt-4 border-t border-border pt-4">
          {mode === "create" ? (
            <CreateForm />
          ) : (
            <JoinForms key={linkedCode} linkedCode={linkedCode} />
          )}
          <button
            type="button"
            onClick={() => {
              setLinkedCode(null);
              setMode("intro");
            }}
            className="motion-fade mt-2 min-h-11 text-sm font-semibold text-muted hover:text-text"
          >
            Kembali
          </button>
        </div>
      )}
    </section>
  );
}

function DeviceNameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <Field label="Nama perangkat ini" hint="Hanya terlihat oleh perangkatmu yang lain.">
      <input
        required
        maxLength={100}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${inputClass} h-11`}
      />
    </Field>
  );
}

function CreateForm() {
  const [name, setName] = useState(defaultDeviceName);
  const { busy, error, run } = useAction();

  const create = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const recoveryPhrase = await requireSync().create(name);
      useSyncStore.setState({ recoveryPhrase });
      void syncNow();
    });
  };

  return (
    <form onSubmit={create} className="flex flex-col gap-3">
      <DeviceNameField value={name} onChange={setName} />
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={busy} className={primaryButton}>
        {busy ? "Menyiapkan…" : "Mulai sinkronisasi"}
      </button>
    </form>
  );
}

const JOIN_TABS = [
  { value: "code", label: "Kode" },
  { value: "phrase", label: "Frasa" },
  { value: "backup", label: "Cadangan akun" },
] as const;

function JoinForms({ linkedCode }: { linkedCode: string | null }) {
  const [tab, setTab] = useState<(typeof JOIN_TABS)[number]["value"]>("code");
  const [name, setName] = useState(defaultDeviceName);
  const id = useId();

  return (
    <div className="flex flex-col gap-3">
      <Tabs
        id={id}
        label="Cara menghubungkan"
        options={JOIN_TABS}
        value={tab}
        onChange={setTab}
        className="rounded-sm"
      />
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${tab}`}
        className="flex flex-col gap-3"
      >
        <DeviceNameField value={name} onChange={setName} />
        {tab === "code" ? <CodeForm deviceName={name} linkedCode={linkedCode} /> : null}
        {tab === "phrase" ? <PhraseForm deviceName={name} /> : null}
        {tab === "backup" ? <BackupForm deviceName={name} /> : null}
      </div>
    </div>
  );
}

function CodeForm({ deviceName, linkedCode }: { deviceName: string; linkedCode: string | null }) {
  const [text, setText] = useState(linkedCode ?? "");
  const [join, setJoin] = useState<PairingJoin | null>(null);
  const [otherRelay, setOtherRelay] = useState<string | null>(null);
  const waiting = useRef<AbortController | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => () => waiting.current?.abort(), []);

  const connect = (event: FormEvent) => {
    event.preventDefault();
    setOtherRelay(null);
    void run(async () => {
      const code = readPairingCode(text);
      if (code === null) throw new SyncError("invalid_pairing", "No pairing code found.");
      const relay = foreignRelay(code);
      if (relay !== null) {
        setOtherRelay(relay);
        return;
      }
      const sync = requireSync();
      const started = await sync.engine.joinPairingInvite(code, deviceName);
      const controller = new AbortController();
      waiting.current = controller;
      setJoin(started);
      try {
        await sync.completePairing(started, {
          signal: controller.signal,
          timeoutMs: APPROVAL_TIMEOUT_MS,
        });
        void syncNow();
      } catch (cause) {
        if (!controller.signal.aborted) throw cause;
      } finally {
        setJoin(null);
      }
    });
  };

  if (join !== null) {
    return (
      <div>
        <p role="status" className="text-sm leading-6 text-text">
          Pastikan perangkat lamamu menampilkan enam angka yang sama, lalu pilih Setujui di sana.
        </p>
        <SasCode sas={join.sas} />
        <button
          type="button"
          onClick={() => waiting.current?.abort()}
          className={`${secondaryButton} w-full`}
        >
          Batalkan
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={connect} className="flex flex-col gap-3">
      <Field
        label="Kode dari perangkat lama"
        hint="Di perangkat yang sudah tersinkron, buka Sync & Perangkat, lalu pilih Tambah perangkat. Pindai QR-nya dengan kamera ponsel, atau salin kodenya ke sini."
      >
        <textarea
          required
          rows={4}
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={`${inputClass} py-2 font-mono`}
        />
      </Field>
      <p className="text-sm leading-6 text-muted">
        Lanjutkan hanya jika kode ini berasal dari perangkatmu sendiri. Kode dari orang lain akan
        membagikan bacaanmu kepadanya.
      </p>
      {otherRelay === null ? null : (
        <p role="alert" className="text-sm leading-6 break-words text-danger">
          Kode ini memakai server lain: {otherRelay}. Jika itu servermu, samakan alamat di Server
          sinkronisasi, lalu coba lagi.
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={busy} className={primaryButton}>
        {busy ? "Menghubungkan…" : "Hubungkan"}
      </button>
    </form>
  );
}

function PhraseForm({ deviceName }: { deviceName: string }) {
  const [phrase, setPhrase] = useState("");
  const { busy, error, run } = useAction();

  const restore = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await requireSync().restoreFromPhrase(phrase, deviceName);
      void syncNow();
    });
  };

  return (
    <form onSubmit={restore} className="flex flex-col gap-3">
      <Field label="Frasa pemulihan (24 kata)">
        <textarea
          required
          rows={4}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={phrase}
          onChange={(event) => setPhrase(event.target.value)}
          className={`${inputClass} py-2`}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={busy} className={primaryButton}>
        {busy ? "Memulihkan…" : "Pulihkan"}
      </button>
    </form>
  );
}

function BackupForm({ deviceName }: { deviceName: string }) {
  const [passphrase, setPassphrase] = useState("");
  const { busy, error, run } = useAction();

  const restore = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("backup");
    void run(async () => {
      const envelope = await readBackup(file instanceof File ? file : null);
      await requireSync().restoreFromAccountBackup(envelope, passphrase, deviceName);
      void syncNow();
    });
  };

  return (
    <form onSubmit={restore} className="flex flex-col gap-3">
      <Field label="Berkas cadangan" hint="Berkas .json yang kamu unduh saat membuat cadangan.">
        <input
          type="file"
          name="backup"
          required
          accept="application/json,.json"
          className="min-h-11 w-full text-sm text-text file:mr-3 file:min-h-11 file:rounded-sm file:border file:border-border file:bg-surface file:px-3 file:font-semibold file:text-text"
        />
      </Field>
      <Field label="Passphrase cadangan">
        <input
          type="password"
          required
          autoComplete="current-password"
          value={passphrase}
          onChange={(event) => setPassphrase(event.target.value)}
          className={`${inputClass} h-11`}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={busy} className={primaryButton}>
        {busy ? "Memulihkan…" : "Pulihkan dari cadangan"}
      </button>
    </form>
  );
}

async function readBackup(file: File | null) {
  try {
    const envelope: unknown = JSON.parse((await file?.text()) ?? "");
    if (isEncryptedAccountBackup(envelope)) return envelope;
  } catch {
    // Reported below, like any other file that is not a backup.
  }
  throw new SyncError("invalid_backup", "Not a backup file.");
}
