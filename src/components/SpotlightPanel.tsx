"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { SURAH_INDEX } from "../data/surah-index";
import { findOutOfRangeSurah } from "../lib/search";
import { buildSpotlight, type SpotlightGroup, type SpotlightItem } from "../lib/spotlight";
import { useQuranStore } from "../lib/store";
import { useSearchIndex } from "../lib/useSearchIndex";
import { SearchIcon } from "./icons";

interface SpotlightPanelProps {
  inputRef: RefObject<HTMLInputElement | null>;
  supportAvailable: boolean;
  onSelect: (item: SpotlightItem) => void;
  onClose: () => void;
}

const LISTBOX_ID = "search-results";
const optionId = (item: SpotlightItem) => `search-option-${item.id}`;

/** Mounted only while search is open, so every opening starts empty. */
export function SpotlightPanel({
  inputRef,
  supportAvailable,
  onSelect,
  onClose,
}: SpotlightPanelProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const { index, failed, retry } = useSearchIndex();

  const theme = useQuranStore((state) => state.theme);
  const readingMode = useQuranStore((state) => state.readingMode);
  const translationsVisible = useQuranStore(
    (state) => state.idTranslation !== null || state.enTranslation !== null,
  );
  const lastViewed = useQuranStore((state) => state.lastViewed);
  const readingLog = useQuranStore((state) => state.readingLog);
  const bookmarks = useQuranStore((state) => state.bookmarks);

  const groups = useMemo(
    () =>
      buildSpotlight(query, {
        index,
        theme,
        readingMode,
        translationsVisible,
        supportAvailable,
        lastViewed,
        readingLog,
        bookmarks,
      }),
    [
      query,
      index,
      theme,
      readingMode,
      translationsVisible,
      supportAvailable,
      lastViewed,
      readingLog,
      bookmarks,
    ],
  );
  const items = groups.flatMap((group) => group.items);
  const active = items[activeIndex];

  const moveTo = (next: number) => {
    const target = Math.max(0, Math.min(next, items.length - 1));
    setActiveIndex(target);
    if (items[target]) {
      document.getElementById(optionId(items[target]))?.scrollIntoView({ block: "nearest" });
    }
  };

  const handleInputKey = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveTo(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveTo(activeIndex - 1);
    } else if (event.key === "Enter" && active) {
      event.preventDefault();
      onSelect(active);
    }
  };

  // Keep Tab inside the panel. Options are reached with the arrow keys.
  const trapTab = (event: KeyboardEvent) => {
    if (event.key !== "Tab") return;
    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
      "input, button:not([tabindex='-1'])",
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-3 sm:px-4 sm:pt-[12dvh]">
      <button
        type="button"
        aria-label="Tutup pencarian"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/60"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Pencarian ayat"
        onKeyDown={trapTab}
        // Fixed height: sized to its results, the panel would move the footer on every query.
        className="relative flex h-[calc(100dvh-1.5rem)] w-full max-w-xl flex-col overflow-hidden rounded-sm border-2 border-border bg-base sm:h-[min(76dvh,36rem)]"
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-4">
          <span className="shrink-0 text-muted">
            <SearchIcon />
          </span>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKey}
            placeholder="Surah, 2:255, juz 30…"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-label="Cari ayat"
            aria-expanded={items.length > 0}
            aria-autocomplete="list"
            aria-activedescendant={active ? optionId(active) : undefined}
            aria-controls={LISTBOX_ID}
            role="combobox"
            className="h-12 w-full min-w-0 bg-transparent text-base text-text outline-none placeholder:text-muted"
          />
          <button
            type="button"
            onClick={onClose}
            className="motion-fade -mr-2 min-h-11 shrink-0 rounded-sm px-2 text-sm font-medium text-muted hover:text-text"
          >
            Tutup
          </button>
        </div>

        <SpotlightStatus
          query={query.trim()}
          count={items.length}
          loading={index === null && !failed}
          failed={failed}
          onRetry={() => {
            // The retry button disappears; keep the keyboard in the panel.
            inputRef.current?.focus();
            retry();
          }}
        />

        <div
          id={LISTBOX_ID}
          role="listbox"
          aria-label="Hasil pencarian"
          hidden={items.length === 0}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2"
        >
          {groups.map((group) => (
            <SpotlightSection
              key={group.id}
              group={group}
              activeItem={active}
              onSelect={onSelect}
              onActivate={(item) => setActiveIndex(items.indexOf(item))}
            />
          ))}
        </div>

        <SpotlightFooter />
      </div>
    </div>
  );
}

function SpotlightStatus({
  query,
  count,
  loading,
  failed,
  onRetry,
}: {
  query: string;
  count: number;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  let message: string | null = null;
  if (query !== "" && count === 0 && !failed) {
    const surah = findOutOfRangeSurah(SURAH_INDEX, query);
    if (surah) message = `${surah.englishName} hanya sampai ayat ${surah.numberOfAyahs}.`;
    else if (query.length < 2) message = "Ketik minimal 2 huruf.";
    else if (loading) message = "Memuat pencarian ayat…";
    else message = `Tidak ada hasil untuk “${query}”. Coba nama surah, 2:255, atau juz 30.`;
  }

  return (
    <div role="status" className="shrink-0">
      {message ? <p className="p-4 text-sm break-words text-muted">{message}</p> : null}
      {query !== "" && count > 0 ? <span className="sr-only">{count} hasil</span> : null}
      {failed && query.length >= 2 ? (
        <div className="flex items-center justify-between gap-3 border-b border-border p-4">
          <p className="text-sm text-danger">
            Pencarian teks gagal dimuat. Periksa koneksi internet.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="motion-fade min-h-11 shrink-0 rounded-sm border border-border px-3 text-sm font-semibold text-text hover:border-primary"
          >
            Coba lagi
          </button>
        </div>
      ) : null}
    </div>
  );
}

function SpotlightSection({
  group,
  activeItem,
  onSelect,
  onActivate,
}: {
  group: SpotlightGroup;
  activeItem: SpotlightItem | undefined;
  onSelect: (item: SpotlightItem) => void;
  onActivate: (item: SpotlightItem) => void;
}) {
  const labelId = `search-group-${group.id}`;
  return (
    <div role="group" aria-labelledby={labelId}>
      <p id={labelId} className="label-caps px-4 pt-3 pb-1">
        {group.label}
      </p>
      {group.items.map((item) => {
        const selected = item === activeItem;
        return (
          <button
            key={item.id}
            id={optionId(item)}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={selected}
            onClick={() => onSelect(item)}
            // Not mouseenter: rows that scroll or render under a resting
            // pointer must not steal the keyboard selection.
            onMouseMove={selected ? undefined : () => onActivate(item)}
            className={`flex min-h-11 w-full scroll-mt-9 scroll-mb-2 items-center justify-between gap-3 border-l-[3px] px-4 py-2 text-left ${
              selected ? "border-primary bg-primary-soft" : "border-transparent"
            }`}
          >
            <SpotlightRow item={item} />
          </button>
        );
      })}
    </div>
  );
}

function SpotlightRow({ item }: { item: SpotlightItem }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-text">{item.title}</span>
        {item.detail ? <span className="block text-xs text-muted">{item.detail}</span> : null}
        {item.snippet ? (
          <span
            lang={item.snippet.rtl ? "ar" : undefined}
            dir={item.snippet.rtl ? "rtl" : "ltr"}
            className={`block break-words text-muted ${
              item.snippet.rtl ? "text-right font-arabic text-lg leading-9" : "text-sm leading-6"
            }`}
          >
            {item.snippet.text}
          </span>
        ) : null}
      </span>
      {item.arabic ? (
        <span lang="ar" dir="rtl" className="shrink-0 font-arabic text-lg text-primary">
          {item.arabic}
        </span>
      ) : null}
    </>
  );
}

const KEY_HINTS = [
  { keys: ["↑", "↓"], label: "Pilih" },
  { keys: ["↵"], label: "Buka" },
  { keys: ["Esc"], label: "Tutup" },
];

/** Sighted hint only: the combobox role already tells screen readers how to move. */
function SpotlightFooter() {
  return (
    <div
      aria-hidden
      data-testid="spotlight-footer"
      className="mt-auto flex shrink-0 items-center gap-4 border-t border-border bg-surface px-4 py-2 text-xs text-muted"
    >
      {KEY_HINTS.map(({ keys, label }) => (
        <span key={label} className="flex items-center gap-1">
          {keys.map((key) => (
            <kbd
              key={key}
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-border bg-base px-1 font-sans text-[0.6875rem] font-semibold text-text"
            >
              {key}
            </kbd>
          ))}
          <span className="ml-0.5">{label}</span>
        </span>
      ))}
    </div>
  );
}
