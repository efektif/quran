"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { downloadText } from "../lib/downloadText";
import {
  BACKUP_MAX_BYTES,
  isOversizedBackup,
  mergeLocalBackup,
  parseLocalBackup,
  serializeLocalBackup,
  type BackupData,
  type BackupPreview,
} from "../lib/localBackup";
import { createReminderIcs } from "../lib/reminderIcs";
import { useQuranStore } from "../lib/store";
import { reviewScheduleStore } from "../lib/useReviewSchedule";

const categories: { key: keyof BackupData; label: string }[] = [
  { key: "bookmarks", label: "Bookmark" },
  { key: "notes", label: "Catatan" },
  { key: "khatams", label: "Siklus khatam" },
  { key: "review", label: "Jadwal Murajaah" },
];

const buttonClass =
  "motion-fade min-h-11 rounded-sm border px-3 text-sm font-semibold disabled:opacity-60";
const secondaryButton = `${buttonClass} border-border bg-base text-primary hover:border-primary`;
const primaryButton = `${buttonClass} border-primary bg-primary text-on-primary`;

const errors = {
  TooLarge: "Ukuran file melebihi batas 2 MB.",
  UnsupportedVersion: "Versi file cadangan ini tidak didukung.",
  Invalid: "File cadangan rusak atau tidak valid.",
};

interface PendingRestore {
  backup: BackupData;
  preview: BackupPreview;
  refreshed: boolean;
}

function readLocalState(): BackupData {
  const { bookmarks, notes, khatams } = useQuranStore.getState();
  return { bookmarks, notes, khatams, review: reviewScheduleStore.read() };
}

function openModal(dialog: HTMLDialogElement | null) {
  if (dialog && !dialog.open) dialog.showModal();
}

export function DataBackup({ hydrated }: { hydrated: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreRef = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const [feedback, setFeedback] = useState("");
  const [time, setTime] = useState("19:00");

  const downloadBackup = () => {
    const content = serializeLocalBackup(readLocalState());
    downloadText("cadangan-quran.json", content, "application/json");
    setFeedback(isOversizedBackup(content) ? "File ini melebihi batas pemulihan 2 MB." : "");
  };

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const { currentTarget } = event;
    const file = currentTarget.files?.[0];
    currentTarget.value = "";
    if (!file) return;
    if (file.size > BACKUP_MAX_BYTES) {
      setFeedback(errors.TooLarge);
      return;
    }
    setLoading(true);
    setFeedback("");
    try {
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      const result = parseLocalBackup(raw);
      if (result._tag !== "Valid") {
        setFeedback(errors[result._tag]);
        return;
      }
      const { preview } = mergeLocalBackup(readLocalState(), result.data);
      setPending({ backup: result.data, preview, refreshed: false });
    } catch {
      setFeedback(errors.Invalid);
    } finally {
      setLoading(false);
    }
  };

  const restore = (dialog: HTMLDialogElement) => {
    if (!pending) return;
    const local = readLocalState();
    const { data, preview } = mergeLocalBackup(local, pending.backup);
    if (JSON.stringify(preview) !== JSON.stringify(pending.preview)) {
      setPending({ ...pending, preview, refreshed: true });
      return;
    }
    const { review, ...quran } = data;
    if (
      quran.bookmarks !== local.bookmarks ||
      quran.notes !== local.notes ||
      quran.khatams !== local.khatams
    ) {
      useQuranStore.setState(quran);
    }
    if (review !== local.review) reviewScheduleStore.write(review);
    dialog.close();
    setFeedback("Cadangan berhasil digabungkan.");
  };

  const downloadReminder = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = createReminderIcs(time, new Date());
    if (result._tag !== "Generated") {
      setFeedback("Pengingat gagal dibuat. Coba periksa jam.");
      return;
    }
    downloadText("pengingat-murajaah.ics", result.content, "text/calendar");
    setFeedback("");
  };

  return (
    <section
      id="cadangan"
      aria-labelledby="backup-title"
      className="mt-6 rounded-sm border border-border bg-base p-4 sm:p-5"
    >
      <h2 id="backup-title" className="font-display text-lg font-bold text-text">
        Cadangan lokal
      </h2>
      <p className="mt-1 text-sm leading-6 text-muted">
        Simpan bookmark, catatan, progres khatam, dan jadwal Murajaah dalam file pribadi.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!hydrated}
          className={secondaryButton}
          onClick={downloadBackup}
        >
          Unduh cadangan (JSON)
        </button>
        <button
          ref={restoreRef}
          type="button"
          disabled={!hydrated}
          aria-disabled={loading}
          aria-haspopup="dialog"
          className={`${secondaryButton} aria-disabled:opacity-60`}
          onClick={() => {
            if (!loading) inputRef.current?.click();
          }}
        >
          Pulihkan dari file (JSON)
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={readFile}
        />
      </div>

      <form onSubmit={downloadReminder} className="mt-4 border-t border-border pt-4">
        <h3 className="font-display font-bold text-text">Pengingat harian (.ics)</h3>
        <p className="mt-1 text-sm leading-6 text-muted">
          Buka file unduhan di aplikasi kalender untuk mengatur pengingat Murajaah.
        </p>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-text">
            Jam pengingat
            <input
              type="time"
              required
              value={time}
              onChange={(event) => setTime(event.target.value)}
              className="min-h-11 w-36 max-w-full rounded-sm border border-border bg-base px-2 text-text tabular-nums"
            />
          </label>
          <button type="submit" className={secondaryButton}>
            Unduh pengingat (.ics)
          </button>
        </div>
      </form>

      <p role="status" className="min-h-12 pt-2 text-sm leading-5 text-muted">
        {loading ? "Memeriksa file cadangan…" : feedback}
      </p>

      {pending ? (
        <dialog
          ref={openModal}
          aria-labelledby="restore-title"
          aria-describedby="restore-description"
          onClose={() => {
            setPending(null);
            restoreRef.current?.focus();
          }}
          className="m-auto max-h-[90dvh] w-[calc(100%_-_1.5rem)] max-w-lg overflow-y-auto rounded-sm border border-border bg-base p-4 text-text backdrop:bg-black/55 sm:p-5"
        >
          <h3 id="restore-title" className="font-display text-lg font-bold">
            Pratinjau pemulihan
          </h3>
          <p id="restore-description" className="mt-2 text-sm leading-6 text-muted">
            Data yang hanya ada di perangkat ini tetap tersimpan. Catatan dengan waktu edit lebih
            baru dipakai. Untuk Murajaah, tanda penghapusan yang lebih baru bisa mengeluarkan ayat
            dari jadwal.
          </p>
          <table className="mt-3 w-full border-collapse text-start text-xs tabular-nums sm:text-sm">
            <caption className="sr-only">Perubahan dari file cadangan</caption>
            <thead>
              <tr className="border-b border-border text-muted">
                <th scope="col" className="py-2 text-start">
                  Data
                </th>
                <th scope="col" className="px-1">
                  Ditambah
                </th>
                <th scope="col" className="px-1">
                  Diperbarui
                </th>
                <th scope="col" className="px-1">
                  Tetap
                </th>
              </tr>
            </thead>
            <tbody>
              {categories.map(({ key, label }) => {
                const { added, updated, unchanged } = pending.preview[key];
                return (
                  <tr key={key} className="border-b border-border">
                    <th scope="row" className="py-2 pe-1 text-start font-medium">
                      {label}
                    </th>
                    <td className="text-center">{added}</td>
                    <td className="text-center">{updated}</td>
                    <td className="text-center">{unchanged}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {pending.preview.unscheduled > 0 ? (
            <p className="mt-3 text-sm text-text">
              {pending.preview.unscheduled} ayat akan dikeluarkan dari jadwal Murajaah.
            </p>
          ) : null}
          <p role="status" className="mt-2 text-sm text-muted">
            {pending.refreshed
              ? "Data berubah. Periksa pratinjau terbaru sebelum menggabungkan."
              : ""}
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={secondaryButton}
              onClick={(event) => event.currentTarget.closest("dialog")?.close()}
            >
              Batal
            </button>
            <button
              type="button"
              className={primaryButton}
              onClick={(event) => {
                const dialog = event.currentTarget.closest("dialog");
                if (dialog) restore(dialog);
              }}
            >
              Gabungkan cadangan
            </button>
          </div>
        </dialog>
      ) : null}
    </section>
  );
}
