"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { onDialogBackdropClick } from "../lib/dialog";
import {
  MAX_TAGS_PER_AYAH,
  NOTE_MAX_LENGTH,
  normalizeTag,
  normalizeTags,
  SUGGESTED_TAGS,
  TAG_MAX_LENGTH,
} from "../lib/notes";
import { useQuranStore } from "../lib/store";

/** What is being written, and what it started from. */
export interface NoteDraft {
  text: string;
  tags: string[];
  newTag: string;
  base: { text: string; tags: string[] };
}

interface AyahNoteEditorProps {
  surah: number;
  ayah: number;
  title: string;
  /** Left unsaved the last time the editor closed. */
  draft?: NoteDraft;
  /** `draft` is what to keep for next time: null after saving or discarding. */
  onClosed: (draft: NoteDraft | null) => void;
}

const COUNT_FORMAT = new Intl.NumberFormat("id-ID");

function storedDraft(key: string): NoteDraft {
  const { notes, tags } = useQuranStore.getState();
  const base = { text: notes[key]?.text ?? "", tags: tags[key] ?? [] };
  return { ...base, newTag: "", base };
}

const isDirty = ({ text, tags, newTag, base }: NoteDraft) =>
  text !== base.text || normalizeTag(newTag) !== "" || tags.join("\n") !== base.tags.join("\n");

/** Writes only what the reader changed, so tags synced meanwhile survive. */
function save(surah: number, ayah: number, { text, tags, newTag, base }: NoteDraft) {
  const store = useQuranStore.getState();
  if (text !== base.text) store.setNote(surah, ayah, text);
  const selected = normalizeTags([...tags, newTag]);
  const original = new Set(base.tags);
  const selectedTags = new Set(selected);
  const added = selected.filter((tag) => !original.has(tag));
  const removed = new Set(base.tags.filter((tag) => !selectedTags.has(tag)));
  if (added.length === 0 && removed.size === 0) return;
  const current = store.tags[`${surah}:${ayah}`] ?? [];
  store.setTags(surah, ayah, [...current.filter((tag) => !removed.has(tag)), ...added]);
}

/** Bottom sheet on phones, dialog elsewhere. Text is only ever rendered as text. */
export function AyahNoteEditor({ surah, ayah, title, draft, onClosed }: AyahNoteEditorProps) {
  const key = `${surah}:${ayah}`;
  const [value, setValue] = useState(() => draft ?? storedDraft(key));
  const storedText = useQuranStore((state) => state.notes[key]?.text ?? "");
  const allTags = useQuranStore((state) => state.tags);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  // Read by the close handler, which also runs for Escape.
  const keepRef = useRef(true);

  const attach = useCallback((dialog: HTMLDialogElement | null) => {
    dialogRef.current = dialog;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    textRef.current?.focus();
  }, []);

  const dirty = isDirty(value);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dirty) return;
    return onDialogBackdropClick(dialog, () => dialog.close());
  }, [dirty]);

  const choices = normalizeTags([
    ...SUGGESTED_TAGS,
    ...Object.values(allTags).flat(),
    ...value.tags,
  ]);
  const selectedTags = new Set(value.tags);
  const full = value.tags.length >= MAX_TAGS_PER_AYAH;

  const close = (keep: boolean) => {
    keepRef.current = keep;
    dialogRef.current?.close();
  };

  const toggle = (tag: string) =>
    setValue((current) => ({
      ...current,
      tags: current.tags.includes(tag)
        ? current.tags.filter((item) => item !== tag)
        : normalizeTags([...current.tags, tag]),
    }));

  const addTag = () => {
    const tag = normalizeTag(value.newTag);
    if (tag === "" || (full && !selectedTags.has(tag))) return;
    setValue((current) => ({
      ...current,
      newTag: "",
      tags: normalizeTags([...current.tags, tag]),
    }));
  };

  const onTagKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    addTag();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(surah, ayah, full ? { ...value, newTag: "" } : value);
    close(false);
  };

  return (
    <dialog
      ref={attach}
      aria-labelledby="note-title"
      onClose={() => onClosed(keepRef.current && dirty ? value : null)}
      className="popover-in mx-auto mt-auto mb-0 max-h-[90dvh] w-full max-w-full overflow-y-auto rounded-t-sm border border-border bg-base p-0 text-text sm:mb-auto sm:max-w-lg sm:rounded-sm"
    >
      <form onSubmit={submit} className="p-4 sm:p-5">
        <h2 id="note-title" className="font-display text-lg font-bold break-words">
          {title}
        </h2>

        <label htmlFor="note-text" className="label-caps mt-4 block">
          Catatan
        </label>
        <textarea
          id="note-text"
          ref={textRef}
          value={value.text}
          onChange={(event) => setValue({ ...value, text: event.target.value })}
          maxLength={NOTE_MAX_LENGTH}
          rows={6}
          placeholder="Renungan atau pengingat untuk ayat ini"
          aria-describedby="note-count"
          className="mt-1.5 block w-full resize-none rounded-sm border border-border bg-base p-3 text-base leading-7 text-text placeholder:text-muted"
        />
        <p id="note-count" className="mt-1 text-right text-xs text-muted tabular-nums">
          {COUNT_FORMAT.format(value.text.length)} / {COUNT_FORMAT.format(NOTE_MAX_LENGTH)}
        </p>
        {storedText !== value.base.text && value.text !== value.base.text ? (
          <p role="alert" className="text-xs leading-5 text-danger">
            Catatan ini berubah di perangkat atau tab lain. Menyimpan akan menggantinya.
          </p>
        ) : null}

        <fieldset className="mt-3 min-w-0">
          <legend className="label-caps">Tag</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {choices.map((tag) => {
              const selected = selectedTags.has(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={selected}
                  disabled={full && !selected}
                  onClick={() => toggle(tag)}
                  className={`motion-fade min-h-11 max-w-full rounded-sm border px-3 text-sm font-semibold break-all disabled:opacity-50 ${
                    selected
                      ? "border-primary bg-primary-soft text-primary"
                      : "border-border text-muted hover:border-primary hover:text-text"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={value.newTag}
              onChange={(event) => setValue({ ...value, newTag: event.target.value })}
              onKeyDown={onTagKey}
              maxLength={TAG_MAX_LENGTH}
              aria-label="Tag baru"
              placeholder="Tag baru"
              autoCapitalize="none"
              className="min-h-11 min-w-0 flex-1 rounded-sm border border-border bg-base px-3 text-base text-text placeholder:text-muted"
            />
            <button
              type="button"
              onClick={addTag}
              disabled={full}
              className="motion-fade min-h-11 shrink-0 rounded-sm border border-border px-3 text-sm font-semibold text-muted hover:border-primary hover:text-text disabled:opacity-50"
            >
              Tambah
            </button>
          </div>
          <p className="mt-1 text-xs text-muted">Maksimal {MAX_TAGS_PER_AYAH} tag per ayat.</p>
        </fieldset>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => close(false)}
            className="motion-fade min-h-11 rounded-sm px-4 text-sm font-semibold text-muted hover:text-text"
          >
            Batal
          </button>
          <button
            type="submit"
            className="motion-fade min-h-11 rounded-sm bg-primary px-5 text-sm font-bold text-on-primary"
          >
            Simpan
          </button>
        </div>
      </form>
    </dialog>
  );
}
