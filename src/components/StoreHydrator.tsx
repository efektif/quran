"use client";

import { useEffect } from "react";

import { rehydrateStore, STORE_STORAGE_KEY, useQuranStore } from "../lib/store";
import { syncSettings } from "../lib/syncSettings";

export function StoreHydrator() {
  useEffect(() => {
    void rehydrateStore().then(async () => {
      if (!syncSettings.get().enabled) return;
      // Loaded on demand: most readers never turn sync on.
      const { startSync } = await import("../lib/syncClient");
      await startSync();
    });

    // Take over what another tab saved, instead of overwriting it with stale state.
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORE_STORAGE_KEY && event.newValue !== null) {
        void useQuranStore.persist.rehydrate();
      }
    };
    // A page restored from the back/forward cache missed those events.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void useQuranStore.persist.rehydrate();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);

    // Keep <html data-theme> in sync after hydration and on later changes.
    const applyTheme = (theme: "dark" | "light") => {
      document.documentElement.dataset.theme = theme;
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", theme === "dark" ? "#20352a" : "#1f5c3d");
    };
    applyTheme(useQuranStore.getState().theme);
    const unsubscribe = useQuranStore.subscribe((state) => applyTheme(state.theme));
    return () => {
      unsubscribe();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  return null;
}
