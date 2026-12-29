"use client";

import { useEffect, useState } from "react";

import {
  dismissSend,
  listSendTargets,
  MAX_SEND_BYTES,
  readInbox,
  safeLinkUrl,
  sendToDevice,
  type SendItem,
  type SyncedDevice,
} from "../../../vendor/@efektif/sync";
import { ayahSendInput } from "../../lib/sendToDevice";
import { useQuranStore } from "../../lib/store";
import { requireSync, syncNow } from "../../lib/syncClient";
import type { SyncMessages } from "../../lib/syncMessages";
import { useSyncStore } from "../../lib/syncSettings";
import { CopyButton, ErrorText, inputClass, primaryButton, secondaryButton, Section, useAction } from "./ui";

const MESSAGES: SyncMessages = {
  invalid_input: `Isi teks atau tautan dulu, maksimal ${MAX_SEND_BYTES / 1024} KB.`,
};

export function SendSection() {
  const state = useSyncStore((store) => store.state);
  const lastViewed = useQuranStore((store) => store.lastViewed);
  const [items, setItems] = useState<SendItem[]>([]);
  const [devices, setDevices] = useState<SyncedDevice[]>([]);
  const [target, setTarget] = useState("");
  const [content, setContent] = useState("");
  const [notice, setNotice] = useState("");
  const { busy, error, run } = useAction(MESSAGES);
  const ayah = ayahSendInput(lastViewed);
  const lastSyncedAt = state?.lastSyncedAt;

  // A new state object follows every change, here or from another device.
  useEffect(() => {
    setItems(readInbox(requireSync().engine, "quran"));
  }, [state]);

  useEffect(() => {
    let current = true;
    listSendTargets(requireSync().engine, "quran")
      .then((list) => {
        if (!current) return;
        setDevices(list);
        setTarget((id) => (list.some((device) => device.deviceId === id) ? id : ""));
      })
      // Offline: "all devices" still works, and the status above says what is wrong.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [lastSyncedAt]);

  const send = (input: { content: string; title?: string }, sent?: () => void) =>
    run(async () => {
      setNotice("");
      const { engine } = requireSync();
      await sendToDevice(engine, "quran", { ...input, targetDeviceId: target || null });
      sent?.();
      await syncNow();
      setNotice(
        engine.getState().pendingChanges > 0
          ? "Disimpan. Akan terkirim saat tersambung."
          : "Terkirim.",
      );
    });

  const dismiss = (id: string) =>
    run(async () => {
      await dismissSend(requireSync().engine, "quran", id);
      void syncNow();
    });

  return (
    <Section
      title="Kirim ke Perangkat"
      description="Kirim teks atau tautan ke perangkatmu yang lain, terenkripsi ujung ke ujung. Kiriman hilang setelah 7 hari."
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send({ content }, () => setContent(""));
        }}
      >
        <textarea
          aria-label="Teks atau tautan"
          placeholder="Teks, tautan, atau catatan singkat"
          rows={3}
          required
          value={content}
          onChange={(event) => setContent(event.target.value)}
          className={`${inputClass} py-2`}
        />
        <select
          aria-label="Perangkat tujuan"
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          className={`${inputClass} min-h-11`}
        >
          <option value="">Semua perangkat lain</option>
          {devices.map((device) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.name ?? "Perangkat tanpa nama"}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={primaryButton}>
            Kirim
          </button>
          {ayah ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void send(ayah)}
              className={secondaryButton}
            >
              Kirim {ayah.title}
            </button>
          ) : null}
        </div>
      </form>
      <p role="status" className="mt-2 text-sm text-muted">
        {notice}
      </p>
      <ErrorText>{error}</ErrorText>

      <h3 className="mt-3 text-sm font-bold text-text">Kiriman masuk</h3>
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-muted">Belum ada kiriman.</p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => {
            const url = safeLinkUrl(item.content);
            const label = item.title ?? item.content.slice(0, 40);
            return (
              <li key={item.id} aria-label={label} className="py-3">
                <p className="text-xs text-muted">Dari {item.fromDeviceName ?? "perangkat lain"}</p>
                {item.title ? (
                  <p className="text-sm font-semibold break-words text-text">{item.title}</p>
                ) : null}
                <p className="max-h-40 overflow-y-auto text-sm break-words whitespace-pre-wrap text-text">
                  {item.content}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <CopyButton text={item.content} label="Salin" />
                  {url ? (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${secondaryButton} inline-flex items-center`}
                    >
                      Buka tautan
                    </a>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void dismiss(item.id)}
                    className={secondaryButton}
                  >
                    Hapus
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {items.length > 0 ? (
        <p className="text-xs text-muted">Menghapus kiriman menghilangkannya dari semua perangkat.</p>
      ) : null}
    </Section>
  );
}
