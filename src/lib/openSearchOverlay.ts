/** DOM event the SearchOverlay listens for to open itself. */
export const SEARCH_OPEN_EVENT = "quran:open-search";

/** Imperative trigger so any button can open the search overlay. */
export function openSearchOverlay(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SEARCH_OPEN_EVENT));
}

/** Fired when search picks the page already open, so the reader returns to its ayah. */
export const REVISIT_EVENT = "quran:revisit";
