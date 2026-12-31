"use client";

import { useSyncExternalStore } from "react";

const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });
const dateTime = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });
const subscribe = () => () => {};
const serverSnapshot = () => null;

/** Device-local time is available once the client hydrates. */
export function LocalSyncTime({
  timestamp,
  showTime = false,
}: {
  timestamp: number;
  showTime?: boolean;
}) {
  const formatter = showTime ? dateTime : date;
  const label = useSyncExternalStore(subscribe, () => formatter.format(timestamp), serverSnapshot);
  return <time dateTime={new Date(timestamp).toISOString()}>{label}</time>;
}
