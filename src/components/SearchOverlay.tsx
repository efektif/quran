"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SURAH_INDEX } from "../data/surah-index";
import { SEARCH_OPEN_EVENT } from "../lib/openSearchOverlay";
import { shouldIgnoreShortcut } from "../lib/shortcuts";
import { useQuranStore } from "../lib/store";
import { filterSearchIndex, makeSnippet, matchSurahs, type SearchResult } from "../lib/search";
import type { SearchIndexEntry } from "../lib/types";
import { SearchIcon } from "./icons";

// Fetched once per session; the index is ~3MB so it only loads on demand.
let indexCache: SearchIndexEntry[] | null = null;

export function SearchOverlay() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  // Bumped by "Coba lagi" to re-run the index fetch.
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const router = useRouter();

  const openOverlay = useCallback(() => setOpen(true), []);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      } else if (
        event.key === "/" &&
        useQuranStore.getState().keyboardShortcuts &&
        !shouldIgnoreShortcut(event)
      ) {
        event.preventDefault();
        openOverlay();
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [openOverlay]);

  useEffect(() => {
    const handler = () => openOverlay();
    window.addEventListener(SEARCH_OPEN_EVENT, handler);
    return () => window.removeEventListener(SEARCH_OPEN_EVENT, handler);
  }, [openOverlay]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setResults([]);
    setActiveIndex(0);
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    // Synchronous, so characters typed right after "/" are not lost.
    inputRef.current?.focus();
    return () => {
      returnFocusRef.current?.focus({ preventScroll: true });
    };
  }, [open]);

  // Every open path (Ctrl+K, "/", header button) lands here, so the lazy index
  // fetch lives in this effect; it aborts on close/unmount.
  useEffect(() => {
    if (!open) return;
    if (indexCache) {
      setStatus("ready");
      return;
    }
    const controller = new AbortController();
    setStatus("loading");
    fetch("/data/search-index.json", { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`search index request failed: ${res.status}`);
        return res.json();
      })
      .then((data: SearchIndexEntry[]) => {
        indexCache = data;
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => controller.abort();
  }, [open, attempt]);

  // Keep Tab inside the panel: wrap from the last
  // focusable back to the first. Options are reached with the arrow keys.
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>("input, button:not([tabindex='-1'])"),
      );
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
  }, [open]);

  // Depends on `status` too: the query can arrive while the index fetch is
  // still in flight, and only the "ready" flip makes the index available.
  useEffect(() => {
    setActiveIndex(0);
    setResults(indexCache ? filterSearchIndex(indexCache, query) : []);
  }, [query, status]);

  const trimmed = query.trim();
  const surahMatches = useMemo(() => matchSurahs(SURAH_INDEX, query), [query]);
  const optionHrefs = [
    ...surahMatches.map(({ meta, ayah }) => surahHref(meta.number, ayah)),
    ...results.map(({ entry }) => surahHref(entry.s, entry.a)),
  ];

  const goTo = useCallback(
    (href: string) => {
      // The page changes: focus must not return to the trigger afterwards.
      returnFocusRef.current = null;
      setOpen(false);
      router.push(href);
    },
    [router],
  );

  const moveTo = (index: number) => {
    setActiveIndex(index);
    document.getElementById(`search-option-${index}`)?.scrollIntoView({ block: "nearest" });
  };

  const handleInputKey = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveTo(Math.max(0, Math.min(activeIndex + 1, optionHrefs.length - 1)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveTo(Math.max(activeIndex - 1, 0));
    } else if (event.key === "Enter" && optionHrefs[activeIndex]) {
      goTo(optionHrefs[activeIndex]);
    }
  };

  const optionProps = (index: number) => ({
    id: `search-option-${index}`,
    type: "button" as const,
    role: "option" as const,
    tabIndex: -1,
    "aria-selected": index === activeIndex,
    onClick: () => goTo(optionHrefs[index]),
    onMouseEnter: () => setActiveIndex(index),
    className: `block min-h-11 w-full px-4 py-3 text-left ${
      index === activeIndex ? "bg-primary-soft" : ""
    }`,
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-3 sm:px-4 sm:pt-24">
      <button
        type="button"
        aria-label="Tutup pencarian"
        tabIndex={-1}
        onClick={() => setOpen(false)}
        className="absolute inset-0 bg-black/60"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Pencarian ayat"
        className="relative w-full max-w-xl overflow-hidden rounded-sm border-2 border-border bg-base"
      >
        <div className="flex items-center gap-2 border-b border-border px-4">
          <span className="shrink-0 text-muted">
            <SearchIcon />
          </span>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKey}
            placeholder="Surah, 2:255, atau kata…"
            autoComplete="off"
            enterKeyHint="search"
            aria-label="Cari ayat"
            aria-expanded={optionHrefs.length > 0}
            aria-autocomplete="list"
            aria-activedescendant={
              optionHrefs.length > 0 ? `search-option-${activeIndex}` : undefined
            }
            aria-controls="search-results"
            role="combobox"
            className="h-12 w-full bg-transparent text-base text-text outline-none placeholder:text-muted"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="motion-fade -mr-2 min-h-11 shrink-0 rounded-sm px-2 text-sm font-medium text-muted hover:text-text"
          >
            Tutup
          </button>
        </div>

        <div role="status">
          {status === "loading" && trimmed.length >= 2 ? (
            <p className="p-4 text-sm text-muted">Memuat indeks pencarian…</p>
          ) : null}
          {status === "ready" && trimmed.length >= 2 ? (
            optionHrefs.length === 0 ? (
              <p className="p-4 text-sm text-muted">Tidak ada hasil untuk “{trimmed}”.</p>
            ) : (
              <span className="sr-only">{optionHrefs.length} hasil</span>
            )
          ) : null}
          {optionHrefs.length === 0 && trimmed.length < 2 && status !== "error" ? (
            <p className="p-4 text-sm text-muted">
              Cari dalam bahasa Indonesia, Inggris, atau Arab. Minimal 2 huruf.
            </p>
          ) : null}
          {status === "error" ? (
            <div className="flex items-center justify-between gap-3 p-4">
              <p className="text-sm text-danger">
                Pencarian teks gagal dimuat. Periksa koneksi internet.
              </p>
              <button
                type="button"
                onClick={() => setAttempt((value) => value + 1)}
                className="motion-fade min-h-11 shrink-0 rounded-sm border border-border px-3 text-sm font-semibold text-text hover:border-primary"
              >
                Coba lagi
              </button>
            </div>
          ) : null}
        </div>

        <div
          id="search-results"
          role="listbox"
          aria-label="Hasil pencarian"
          className="max-h-[60dvh] overflow-y-auto overscroll-contain"
        >
          {surahMatches.map(({ meta, ayah }, index) => (
            <button key={`surah-${meta.number}`} {...optionProps(index)}>
              <span className="flex items-center justify-between gap-3">
                <span>
                  <span className="block font-display text-base font-bold text-text">
                    {meta.number}. {meta.englishName}
                  </span>
                  <span className="block text-xs text-muted">
                    {ayah === null ? `${meta.numberOfAyahs} ayat` : `Buka ayat ${ayah}`}
                  </span>
                </span>
                <span lang="ar" dir="rtl" className="shrink-0 font-arabic text-xl text-primary">
                  {meta.name}
                </span>
              </span>
            </button>
          ))}

          {results.map((result, index) => {
            const meta = SURAH_INDEX[result.entry.s - 1];
            const text =
              result.field === "ar"
                ? result.entry.ar
                : result.field === "id"
                  ? result.entry.id
                  : result.entry.en;
            return (
              <button
                key={`${result.entry.s}:${result.entry.a}`}
                {...optionProps(surahMatches.length + index)}
              >
                <span className="mb-0.5 block text-xs font-bold text-primary">
                  {meta?.englishName} {result.entry.s}:{result.entry.a}
                </span>
                <span
                  className={`block text-sm leading-6 text-text ${result.field === "ar" ? "font-arabic text-right text-base" : ""}`}
                  dir={result.field === "ar" ? "rtl" : "ltr"}
                >
                  {makeSnippet(text, result.offset, query.trim().length)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function surahHref(surah: number, ayah: number | null): string {
  return ayah === null ? `/surah/${surah}/` : `/surah/${surah}/?ayat=${ayah}`;
}
