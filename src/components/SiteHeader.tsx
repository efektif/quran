"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { ABOUT_URL } from "../lib/constants";
import { useQuranStore } from "../lib/store";
import {
  ID_TRANSLATIONS,
  EN_TRANSLATIONS,
  type TranslationSource,
} from "../data/translation-sources";
import { openSearchOverlay } from "../lib/openSearchOverlay";
import { syncLabel, useSyncStore } from "../lib/syncSettings";
import { MenuIcon, MoonIcon, SearchIcon, SettingsIcon, SunIcon } from "./icons";

const NAV_ITEMS = [
  { href: "/", label: "Surah" },
  { href: "/bookmarks/", label: "Bookmark" },
  { href: "/sholat/", label: "Sholat" },
] as const;

const iconButtonClass =
  "motion-fade flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-on-chrome/90 hover:bg-on-chrome/10 hover:text-on-chrome";

export function SiteHeader() {
  const pathname = usePathname();
  const theme = useQuranStore((state) => state.theme);
  const setTheme = useQuranStore((state) => state.setTheme);

  return (
    <header className="on-chrome sticky top-0 z-40 border-b-[3px] border-double border-gold/70 bg-chrome text-on-chrome">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-1 px-2 sm:px-4">
        <Link
          href="/"
          className="mr-2 hidden min-h-11 items-center font-arabic text-xl whitespace-nowrap sm:flex"
          aria-label="Al-Quran — beranda"
        >
          Al-Quran
        </Link>

        <MainNav pathname={pathname} />

        <button
          type="button"
          onClick={openSearchOverlay}
          aria-label="Cari ayat atau surah"
          aria-keyshortcuts="/ Control+K Meta+K"
          className="motion-fade flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-sm text-sm font-medium text-on-chrome/90 hover:bg-on-chrome/10 hover:text-on-chrome sm:mx-1 sm:h-9 sm:w-auto sm:border sm:border-on-chrome/50 sm:px-2.5"
        >
          <SearchIcon />
          <span className="hidden sm:inline">Cari</span>
          <kbd aria-hidden className="hidden font-sans text-xs text-on-chrome/80 sm:inline">
            <span className="key-mac">⌘K</span>
            <span className="key-other">Ctrl K</span>
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={theme === "dark" ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
          className={iconButtonClass}
        >
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>

        <SettingsMenu />
      </div>
    </header>
  );
}

function isActive(href: string, pathname: string): boolean {
  return href === "/"
    ? pathname === "/" || pathname.startsWith("/surah/") || pathname.startsWith("/juz/")
    : pathname.startsWith(href);
}

function currentValue(href: string, pathname: string) {
  if (!isActive(href, pathname)) return undefined;
  return pathname === href ? "page" : "true";
}

/*
 * Inline links need ~354px next to the three buttons, so narrower screens get a
 * native popover (Esc, outside tap and focus return come with it). The breakpoint
 * is in rem, so larger browser text also gets the compact menu.
 */
function MainNav({ pathname }: { pathname: string }) {
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const currentLabel = NAV_ITEMS.find((item) => isActive(item.href, pathname))?.label;
  const closeMenu = () => menuRef.current?.hidePopover();

  return (
    <nav className="flex min-w-0 flex-1 items-center" aria-label="Navigasi utama">
      <div className="hidden items-center min-[24rem]:flex">
        {NAV_ITEMS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={currentValue(item.href, pathname)}
            className={`motion-fade flex min-h-11 min-w-11 items-center justify-center rounded-sm px-2 text-sm sm:px-3 ${
              isActive(item.href, pathname)
                ? "font-bold text-on-chrome underline decoration-gold decoration-2 underline-offset-8"
                : "font-medium text-on-chrome/80 hover:bg-on-chrome/10 hover:text-on-chrome"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>

      <div
        className="min-w-0 min-[24rem]:hidden"
        onBlur={(event) => {
          // Tabbing out closes the menu, so it never covers the focused element.
          const next = event.relatedTarget;
          if (next && !event.currentTarget.contains(next)) closeMenu();
        }}
      >
        <button
          type="button"
          popoverTarget={menuId}
          aria-label={currentLabel ? `Menu navigasi: ${currentLabel}` : "Menu navigasi"}
          className="motion-fade flex h-11 max-w-full min-w-11 items-center gap-2 rounded-sm px-2 text-sm font-bold text-on-chrome hover:bg-on-chrome/10"
        >
          <MenuIcon />
          <span className="truncate">{currentLabel ?? "Menu"}</span>
        </button>
        <div
          ref={menuRef}
          id={menuId}
          popover="auto"
          className="popover-in off-chrome fixed top-(--header-h) right-auto bottom-auto left-2 m-0 mt-1 w-52 origin-top-left rounded-sm border border-border bg-base p-1 text-text min-[24rem]:hidden"
        >
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={closeMenu}
              aria-current={currentValue(item.href, pathname)}
              className={`motion-fade flex min-h-11 items-center rounded-sm px-3 text-sm hover:bg-surface ${
                isActive(item.href, pathname)
                  ? "font-bold text-primary underline decoration-gold decoration-2 underline-offset-8"
                  : "font-medium"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </nav>
  );
}

function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const [downloadState, setDownloadState] = useState<"idle" | "working" | "done" | "error">("idle");
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const idTranslation = useQuranStore((state) => state.idTranslation);
  const setIdTranslation = useQuranStore((state) => state.setIdTranslation);
  const enTranslation = useQuranStore((state) => state.enTranslation);
  const setEnTranslation = useQuranStore((state) => state.setEnTranslation);
  const keyboardShortcuts = useQuranStore((state) => state.keyboardShortcuts);
  const setKeyboardShortcuts = useQuranStore((state) => state.setKeyboardShortcuts);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    // Tabbing out of the panel closes it, so it never covers the focused element.
    const handleFocus = (event: FocusEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("focusin", handleFocus);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("focusin", handleFocus);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const downloadOfflineData = async () => {
    if (!("caches" in window)) {
      setDownloadState("error");
      return;
    }
    setDownloadState("working");
    try {
      // Cache name must match DATA_CACHE in public/sw.js.
      const cache = await caches.open("quran-data-v1");
      await cache.add("/data/juz-map.json");
      await cache.add("/data/search-index.json");
      await Promise.all(
        Array.from({ length: 114 }, (_, index) => cache.add(`/data/surah/${index + 1}.json`)),
      );
      setDownloadState("done");
    } catch {
      setDownloadState("error");
    }
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Pengaturan"
        aria-expanded={open}
        className={iconButtonClass}
      >
        <SettingsIcon />
      </button>

      {open ? (
        <div className="off-chrome absolute right-0 z-50 mt-2 max-h-[calc(100dvh-5rem)] w-72 overflow-y-auto overscroll-contain rounded-sm border border-border bg-base p-3 text-text">
          <TranslationGroup
            legend="Terjemahan Indonesia"
            sources={ID_TRANSLATIONS}
            value={idTranslation}
            onSelect={setIdTranslation}
          />
          <TranslationGroup
            legend="Terjemahan Inggris"
            sources={EN_TRANSLATIONS}
            value={enTranslation}
            onSelect={setEnTranslation}
          />

          <MenuSection title="Target baca">
            <Link
              href="/khatam/"
              onClick={() => setOpen(false)}
              className="motion-fade flex min-h-11 w-full items-center rounded-sm border border-border px-3 text-sm font-medium hover:border-primary"
            >
              Khatam Planner
            </Link>
          </MenuSection>

          <MenuSection title="Sync & Perangkat">
            <SyncLink onNavigate={() => setOpen(false)} />
            <Link
              href="/bookmarks/#cadangan"
              onClick={() => setOpen(false)}
              className="motion-fade mt-2 flex min-h-11 w-full items-center rounded-sm border border-border px-3 text-sm font-medium hover:border-primary"
            >
              Cadangan &amp; pengingat
            </Link>
          </MenuSection>

          <MenuSection title="Offline">
            <button
              type="button"
              onClick={downloadOfflineData}
              disabled={downloadState === "working"}
              className="motion-fade min-h-11 w-full rounded-sm border border-border px-3 text-left text-sm font-medium hover:border-primary disabled:opacity-60"
            >
              <span aria-live="polite">
                {downloadState === "working"
                  ? "Mengunduh 114 surah…"
                  : downloadState === "done"
                    ? "Data offline tersimpan"
                    : downloadState === "error"
                      ? "Unduhan gagal. Coba lagi"
                      : "Unduh semua data (±16 MB)"}
              </span>
            </button>
          </MenuSection>

          <div className="hidden sm:block">
            <MenuSection title="Keyboard">
              <label className="flex min-h-11 items-center gap-3 rounded-sm px-3 text-sm font-medium hover:bg-surface">
                <input
                  type="checkbox"
                  checked={keyboardShortcuts}
                  onChange={(event) => setKeyboardShortcuts(event.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
                Pintasan satu tombol
              </label>
              <p className="px-3 text-xs leading-5 text-muted">
                J / K: ayat berikutnya / sebelumnya. Garis miring ( / ): cari.{" "}
                <span className="key-mac">⌘K</span>
                <span className="key-other">Ctrl K</span> selalu membuka pencarian.
              </p>
            </MenuSection>
          </div>

          <div className="flex border-t border-border pt-2">
            <Link href="/changelog/" onClick={() => setOpen(false)} className={menuLinkClass}>
              Changelog
            </Link>
            <a href={ABOUT_URL} target="_blank" rel="noopener noreferrer" className={menuLinkClass}>
              Tentang ↗
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SyncLink({ onNavigate }: { onNavigate: () => void }) {
  const label = useSyncStore(syncLabel);
  return (
    <Link
      href="/sync/"
      onClick={onNavigate}
      className="motion-fade flex min-h-11 w-full items-center justify-between gap-3 rounded-sm border border-border px-3 text-sm font-medium hover:border-primary"
    >
      {label === null ? "Sinkronkan perangkatmu" : "Kelola sinkronisasi"}
      {label === null ? null : <span className="text-xs text-muted">{label}</span>}
    </Link>
  );
}

const menuLinkClass =
  "motion-fade flex min-h-11 items-center rounded-sm px-3 text-sm font-medium text-muted hover:bg-surface hover:text-text";

function MenuSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <p className="label-caps mb-2">{title}</p>
      {children}
    </div>
  );
}

function TranslationGroup({
  legend,
  sources,
  value,
  onSelect,
}: {
  legend: string;
  sources: TranslationSource[];
  value: string | null;
  onSelect: (identifier: string | null) => void;
}) {
  const name = useId();
  const options = [{ identifier: null, label: "Sembunyikan" }, ...sources];
  return (
    <fieldset className="mb-3">
      <legend className="label-caps mb-1">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.identifier ?? "none"}
          className="motion-fade flex min-h-10 cursor-pointer items-center gap-3 rounded-sm px-3 text-sm font-medium hover:bg-surface has-checked:text-primary"
        >
          <input
            type="radio"
            name={name}
            checked={value === option.identifier}
            onChange={() => onSelect(option.identifier)}
            className="h-4 w-4 accent-[var(--primary)]"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
