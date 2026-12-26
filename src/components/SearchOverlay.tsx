"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { REVISIT_EVENT, SEARCH_OPEN_EVENT } from "../lib/openSearchOverlay";
import { shouldIgnoreShortcut } from "../lib/shortcuts";
import { randomAyahHref, randomSurahHref, type SpotlightItem } from "../lib/spotlight";
import { useQuranStore } from "../lib/store";
import { isSupportAvailable, openSupportDialog } from "../lib/support";
import { SpotlightPanel } from "./SpotlightPanel";

const NOTICE_MS = 2500;

const focusElement = (element: HTMLElement | null) => element?.focus({ preventScroll: true });

/** Global search: Ctrl/⌘+K, "/" or the header button. */
export function SearchOverlay() {
  const [open, setOpen] = useState(false);
  // Confirms an action whose effect may not be visible on the current page.
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  const show = useCallback(() => {
    // Under a native modal dialog the panel would be visible but inert.
    if (inputRef.current || document.querySelector("dialog[open]")) return;
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    // Synchronous, so characters typed right after "/" are not lost and
    // phones open the keyboard.
    flushSync(() => {
      setNotice(null);
      setOpen(true);
    });
    focusElement(inputRef.current);
  }, []);

  /** Unmounts the panel before returning, so actions run on the page as it was. */
  const close = useCallback((restoreFocus = true) => {
    if (!inputRef.current) return;
    flushSync(() => setOpen(false));
    if (restoreFocus) focusElement(returnFocusRef.current);
    returnFocusRef.current = null;
  }, []);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (inputRef.current) close();
        else show();
      } else if (
        event.key === "/" &&
        useQuranStore.getState().keyboardShortcuts &&
        !shouldIgnoreShortcut(event)
      ) {
        event.preventDefault();
        show();
      } else if (event.key === "Escape") {
        close();
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener(SEARCH_OPEN_EVENT, show);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener(SEARCH_OPEN_EVENT, show);
    };
  }, [show, close]);

  useEffect(() => {
    if (notice === null) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const goTo = (href: string) => {
    // The page changes: focus must not return to the trigger afterwards.
    close(false);
    if (href === window.location.pathname + window.location.search) {
      window.dispatchEvent(new Event(REVISIT_EVENT));
    } else {
      router.push(href);
    }
  };

  const select = ({ target }: SpotlightItem) => {
    if ("href" in target) {
      goTo(target.href);
      return;
    }
    const store = useQuranStore.getState();
    switch (target.action) {
      case "random-ayah":
        goTo(randomAyahHref(Math.random()));
        break;
      case "random-surah":
        goTo(randomSurahHref(Math.random()));
        break;
      case "support":
        close();
        openSupportDialog();
        break;
      case "toggle-mode": {
        const mode = store.readingMode === "mushaf" ? "pager" : "mushaf";
        close();
        store.setReadingMode(mode);
        setNotice(mode === "mushaf" ? "Mode Mushaf aktif" : "Mode Scroll aktif");
        break;
      }
      case "toggle-theme": {
        const theme = store.theme === "dark" ? "light" : "dark";
        close();
        store.setTheme(theme);
        setNotice(theme === "dark" ? "Mode gelap aktif" : "Mode terang aktif");
        break;
      }
      case "toggle-translation": {
        const visible = store.idTranslation !== null || store.enTranslation !== null;
        close();
        store.toggleTranslations();
        setNotice(visible ? "Terjemahan disembunyikan" : "Terjemahan ditampilkan");
        break;
      }
    }
  };

  return (
    <>
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 top-[calc(var(--header-h)+0.5rem)] z-40 flex justify-center px-4"
      >
        {notice ? (
          <p className="rounded-sm border border-border bg-base px-4 py-2 text-sm font-semibold text-text">
            {notice}
          </p>
        ) : null}
      </div>
      {open ? (
        <SpotlightPanel
          inputRef={inputRef}
          supportAvailable={isSupportAvailable(pathname)}
          onSelect={select}
          onClose={() => close()}
        />
      ) : null}
    </>
  );
}
