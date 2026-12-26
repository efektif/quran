import { useEffect, useState } from "react";

import type { SearchIndexEntry } from "./types";

// Fetched once per session; the index is ~3MB so it only loads on demand.
let indexCache: SearchIndexEntry[] | null = null;

/** Loads the verse index on mount and aborts the request on unmount. */
export function useSearchIndex() {
  const [index, setIndex] = useState(indexCache);
  const [failed, setFailed] = useState(false);
  // Bumped by retry() to run the fetch again.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (indexCache) return;
    const controller = new AbortController();
    fetch("/data/search-index.json", { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`search index request failed: ${res.status}`);
        return res.json();
      })
      .then((data: SearchIndexEntry[]) => {
        indexCache = data;
        setIndex(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  const retry = () => {
    setFailed(false);
    setAttempt((value) => value + 1);
  };

  return { index, failed, retry };
}
