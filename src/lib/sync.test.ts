import { describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";

import {
  InMemoryRelay,
  InMemoryRelayTransport,
  isEncryptedAccountBackup,
  LocalStorageSyncStorage,
  dismissSend,
  MemorySyncStorage,
  readInbox,
  sendToDevice,
  SyncEngine,
  SyncError,
  type SyncStorage,
  type SyncTransport,
} from "../../vendor/@efektif/sync";
import { currentKhatamView } from "./khatam";
import { createPlan, recordUpTo } from "./khatamPlanner";
import {
  activeSchedule,
  createMemoryReviewStore,
  enrollRecords,
  rateRecord,
  restoreRecord,
  REVIEW_STORAGE_KEY,
  serializeReviewRecords,
  unenrollRecord,
  type ReviewRecords,
} from "./reviewSchedule";
import { createQuranState, STORE_STORAGE_KEY, type QuranState } from "./store";
import { QuranSync, REVIEW_RECORD } from "./sync";
import { guardBootShadow } from "./syncClient";
import { createSyncSettings, EMPTY_SHADOW } from "./syncSettings";

const PASSPHRASE = "bismillah pagi hari";
const FAST = { pollIntervalMs: 1, timeoutMs: 2_000 };
const TODAY = "2026-12-29";
const fails = (code: string) => expect.objectContaining({ name: "SyncError", code });

function memoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const entries = new Map<string, string>();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  };
}

/** The real transport, with a switch for the network cable. */
function cabled(transport: SyncTransport) {
  const cable = { plugged: true };
  const proxy = new Proxy(transport, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        if (!cable.plugged) throw new SyncError("network", "offline");
        return value.apply(target, args);
      };
    },
  });
  return { cable, transport: proxy };
}

function world() {
  const relay = new InMemoryRelay({
    verifyAccountToken: async (token) => (token === "token-1" ? "account-1" : null),
  });
  const device = async (
    initial: Partial<QuranState> = {},
    storage: SyncStorage = new MemorySyncStorage(),
    initialReview: ReviewRecords = {},
  ) => {
    const store = createStore(createQuranState);
    store.setState(initial);
    const reviewStore = createMemoryReviewStore(initialReview);
    const settingsStorage = memoryStorage();
    const { cable, transport } = cabled(new InMemoryRelayTransport(relay));
    const open = () =>
      QuranSync.open({
        store,
        reviewStore,
        settings: createSyncSettings(settingsStorage),
        transport,
        storage,
        // Looked up per call, so faked time reaches the engine's clock too.
        now: () => Date.now(),
      });
    return { store, reviewStore, settingsStorage, cable, transport, open, sync: await open() };
  };
  return { relay, device };
}
type Device = Awaited<ReturnType<ReturnType<typeof world>["device"]>>;

async function pair(host: Device, guest: Device, name = "Ponsel") {
  const offer = await host.sync.engine.createPairingInvite();
  const join = await guest.sync.engine.joinPairingInvite(offer.qrPayload, name);
  const request = await host.sync.engine.waitForPairingRequest(offer.pairingId, FAST);
  expect(request).toMatchObject({ deviceName: name, sas: join.sas });
  expect(join.sas).toMatch(/^\d{6}$/);
  await host.sync.engine.approvePairing(request);
  await guest.sync.completePairing(join, FAST);
  await guest.sync.sync();
}

async function converge(...devices: Device[]) {
  for (const { sync } of [...devices, ...devices]) await sync.sync();
}

const read = (device: Device, surah: number, ...ayat: number[]) => {
  for (const ayah of ayat) {
    device.store.getState().setLastViewed(surah, ayah);
    device.store.getState().logAyahRead(surah, ayah, TODAY);
  }
};
const saved = (device: Device) =>
  device.store
    .getState()
    .bookmarks.map(({ surah, ayah }) => `${surah}:${ayah}`)
    .sort();
const position = (device: Device) => {
  const { lastViewed } = device.store.getState();
  return lastViewed && `${lastViewed.surahNumber}:${lastViewed.ayahNumber}`;
};
const khatam = (device: Device) => currentKhatamView(device.store.getState().khatams);

async function twoDevices(first: Partial<QuranState> = {}, second: Partial<QuranState> = {}) {
  const { relay, device } = world();
  const a = await device(first);
  const recoveryPhrase = await a.sync.create("Laptop");
  await a.sync.sync();
  const b = await device(second);
  await pair(a, b);
  await converge(a, b);
  return { relay, device, a, b, recoveryPhrase };
}

describe("joining", () => {
  it("joins what both devices already had", async () => {
    const { a, b } = await twoDevices(
      {
        theme: "dark",
        bookmarks: [
          { surah: 2, ayah: 255, createdAt: 1_000 },
          { surah: 18, ayah: 10, createdAt: 2_000 },
        ],
        lastViewed: { surahNumber: 2, ayahNumber: 5, timestamp: 5_000 },
        khatams: { "1": [[1, 12]] },
      },
      {
        bookmarks: [
          { surah: 18, ayah: 10, createdAt: 9_000 },
          { surah: 36, ayah: 1, createdAt: 3_000 },
        ],
        khatams: { "1": [[10, 20]] },
      },
    );
    for (const device of [a, b]) {
      expect(saved(device)).toEqual(["18:10", "2:255", "36:1"]);
      expect(device.store.getState().theme).toBe("dark");
      expect(device.store.getState().khatams).toEqual({ "1": [[1, 20]] });
      expect(position(device)).toBe("2:5");
    }
    expect(b.store.getState().bookmarks).toEqual(a.store.getState().bookmarks);
    expect(a.sync.engine.getState().pendingChanges).toBe(0);
  });

  it("keeps the newest position when the joining device read last", async () => {
    const { a, b } = await twoDevices(
      { lastViewed: { surahNumber: 2, ayahNumber: 5, timestamp: 5_000 } },
      { lastViewed: { surahNumber: 67, ayahNumber: 3, timestamp: Date.now() + 60_000 } },
    );
    expect([position(a), position(b)]).toEqual(["67:3", "67:3"]);
  });

  it("restores everything from the recovery phrase", async () => {
    const { device, a, recoveryPhrase } = await twoDevices();
    expect(recoveryPhrase.split(" ")).toHaveLength(24);
    a.store.getState().toggleBookmark(2, 255);
    await a.sync.sync();
    const tablet = await device();
    await tablet.sync.restoreFromPhrase(recoveryPhrase.toUpperCase(), "Tablet");
    await tablet.sync.sync();
    expect(saved(tablet)).toEqual(["2:255"]);
  });

  it("does not let a rejected device in", async () => {
    const { a, device } = await twoDevices();
    const stranger = await device();
    const offer = await a.sync.engine.createPairingInvite();
    const join = await stranger.sync.engine.joinPairingInvite(offer.qrPayload, "Asing");
    await a.sync.engine.waitForPairingRequest(offer.pairingId, FAST);
    await a.sync.engine.rejectPairing(offer.pairingId);
    await expect(
      stranger.sync.completePairing(join, { ...FAST, timeoutMs: 20 }),
    ).rejects.toBeInstanceOf(SyncError);
    expect(stranger.sync.engine.getState().status).toBe("uninitialized");
  });

  it("refuses a code from an app that does not include the Quran", async () => {
    const { device } = world();
    const guest = await device();
    const other = await SyncEngine.open({
      transport: guest.transport,
      storage: new MemorySyncStorage(),
    });
    await other.createVault("Util", ["util"]);
    const offer = await other.createPairingInvite();
    const join = await guest.sync.engine.joinPairingInvite(offer.qrPayload, "Ponsel");
    await other.approvePairing(await other.waitForPairingRequest(offer.pairingId, FAST));
    await expect(guest.sync.completePairing(join, FAST)).rejects.toEqual(
      fails("insufficient_access"),
    );
    expect(guest.sync.engine.getState().status).toBe("uninitialized");
  });
});

describe("bookmarks", () => {
  it("sends additions and removals both ways, with their dates", async () => {
    const { a, b } = await twoDevices();
    a.store.getState().toggleBookmark(2, 255);
    b.store.getState().toggleBookmark(18, 10);
    await converge(a, b);
    expect(saved(a)).toEqual(["18:10", "2:255"]);
    const byAyah = (device: Device) =>
      Object.fromEntries(
        device.store.getState().bookmarks.map((item) => [item.ayah, item.createdAt]),
      );
    expect(byAyah(b)).toEqual(byAyah(a));

    b.store.getState().toggleBookmark(2, 255);
    await converge(b, a);
    expect([saved(a), saved(b)]).toEqual([["18:10"], ["18:10"]]);
  });

  it("keeps an ayah saved again while another device removed it", async () => {
    const { a, b } = await twoDevices({ bookmarks: [{ surah: 1, ayah: 1, createdAt: 1 }] });
    a.store.getState().toggleBookmark(1, 1);
    b.store.getState().toggleBookmark(1, 1);
    await b.sync.flush();
    b.store.getState().toggleBookmark(1, 1);
    await converge(a, b);
    expect([saved(a), saved(b)]).toEqual([["1:1"], ["1:1"]]);
  });

  it("never drops a tap made while remote changes arrive", async () => {
    const { a, b } = await twoDevices();
    for (let ayah = 1; ayah <= 20; ayah += 1) a.store.getState().toggleBookmark(2, ayah);
    await a.sync.sync();
    const stop = b.store.subscribe((state, previous) => {
      if (previous.bookmarks.length === 0 && state.bookmarks.length > 0) {
        stop();
        b.store.getState().toggleBookmark(114, 6);
      }
    });
    await converge(b, a);
    expect(saved(b)).toContain("114:6");
    expect(saved(a)).toEqual(saved(b));
    expect(saved(a)).toHaveLength(21);
  });
});

describe("reading progress", () => {
  it("lets lastRead go back without losing khatam progress", async () => {
    const { a, b } = await twoDevices();
    read(a, 1, 1, 2, 3, 4, 5, 6, 7);
    read(a, 2, 1, 2, 3);
    await converge(a, b);
    expect(position(b)).toBe("2:3");
    expect(khatam(b)).toMatchObject({
      ayahsRead: 10,
      furthestProgress: { surah: 2, ayah: 3 },
    });

    // On purpose, back to an earlier ayah on the other device.
    read(b, 1, 5);
    await converge(b, a);
    for (const device of [a, b]) {
      expect(position(device)).toBe("1:5");
      expect(khatam(device)).toMatchObject({
        ayahsRead: 10,
        furthestProgress: { surah: 2, ayah: 3 },
      });
    }
  });

  it("does not let a read sent late overwrite a newer one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { a, b } = await twoDevices();
      const start = Date.now();
      a.cable.plugged = false;
      vi.setSystemTime(start + 100);
      read(a, 2, 10); // not queued yet
      vi.setSystemTime(start + 200);
      read(b, 2, 20);
      await b.sync.sync();
      vi.setSystemTime(start + 300);
      a.cable.plugged = true;
      await converge(a, b);
      for (const device of [a, b]) {
        expect(device.store.getState().lastViewed).toEqual({
          surahNumber: 2,
          ayahNumber: 20,
          timestamp: start + 200,
        });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a read made after receiving one from a device with a faster clock", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { a, b } = await twoDevices();
      const start = Date.now();
      vi.setSystemTime(start + 60_000); // b's clock
      read(b, 2, 20);
      await b.sync.sync();
      vi.setSystemTime(start); // a's clock
      await a.sync.sync();
      expect(position(a)).toBe("2:20");
      read(a, 2, 10);
      await converge(a, b);
      for (const device of [a, b]) expect(position(device)).toBe("2:10");
    } finally {
      vi.useRealTimers();
    }
  });

  it("joins ayat read offline on two devices", async () => {
    const { a, b } = await twoDevices();
    a.cable.plugged = false;
    b.cable.plugged = false;
    // In the past: the engine dates a read from the future as "now".
    const start = Date.now() - 1_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(start);
      read(a, 1, 1, 2, 3, 4);
      vi.setSystemTime(start + 100); // b is the later reader
      read(b, 1, 4, 5, 6, 7);
    } finally {
      vi.useRealTimers();
    }
    await expect(a.sync.sync()).rejects.toEqual(fails("network"));
    await b.sync.flush();
    a.cable.plugged = true;
    b.cable.plugged = true;
    await converge(a, b);
    for (const device of [a, b]) {
      expect(device.store.getState().khatams).toEqual({ "1": [[1, 7]] });
      expect(position(device)).toBe("1:7");
    }
  });

  it("starts a new khatam everywhere and keeps the old one", async () => {
    const { a, b } = await twoDevices();
    read(a, 1, 1, 2);
    a.store.getState().startKhatam();
    await converge(a, b);
    expect(khatam(b)).toMatchObject({ khatam: 2, ayahsRead: 0 });
    read(b, 1, 1);
    await converge(b, a);
    expect(a.store.getState().khatams).toEqual({ "1": [[1, 2]], "2": [[1, 1]] });
  });
});

describe("settings", () => {
  it("merges different settings and leaves the location on its device", async () => {
    const { a, b } = await twoDevices();
    a.store.getState().setTheme("dark");
    a.store
      .getState()
      .setLocation({ label: "Rumah", latitude: -6, longitude: 106, timezone: "Asia/Jakarta" });
    b.store.getState().setReadingMode("pager");
    b.store.getState().setEnTranslation("en.sahih");
    await converge(a, b);
    for (const device of [a, b]) {
      expect(device.store.getState()).toMatchObject({ theme: "dark", readingMode: "pager" });
    }
    expect(b.store.getState().location).toBeNull();
  });

  it("ignores values this version does not know, without sending them back", async () => {
    const { a, b } = await twoDevices();
    await a.sync.engine.enqueueChange({
      type: "lww",
      appId: "quran",
      recordId: "settings",
      set: { theme: "sepia", readingMode: "pager" },
    });
    await converge(a, b);
    expect(b.store.getState()).toMatchObject({ theme: "light", readingMode: "pager" });
    expect(b.sync.engine.getRecord("quran", "lww", "settings")).toMatchObject({ theme: "sepia" });
  });
});

describe("offline and restarts", () => {
  it("stops at a failed outbox write and retries without advancing the shadow", async () => {
    const { a, b } = await twoDevices();
    a.store.getState().toggleBookmark(1, 1);
    a.store.getState().toggleBookmark(1, 2);

    const error = new Error("Outbox write failed");
    const write = a.sync.engine.enqueueChange.bind(a.sync.engine);
    const enqueue = vi
      .spyOn(a.sync.engine, "enqueueChange")
      .mockImplementationOnce(write)
      .mockRejectedValueOnce(error);
    try {
      const flushing = a.sync.flush();
      expect(a.sync.flush()).toBe(flushing);
      await expect(flushing).rejects.toBe(error);
      expect(enqueue).toHaveBeenCalledTimes(2);
      expect(createSyncSettings(a.settingsStorage).get().shadow.bookmarks).toEqual({});
    } finally {
      enqueue.mockRestore();
    }

    await converge(a, b);
    expect(saved(b)).toEqual(["1:1", "1:2"]);
  });

  it("sends what changed before the engine was running", async () => {
    const { a, b } = await twoDevices({ bookmarks: [{ surah: 1, ayah: 1, createdAt: 1 }] });
    await a.sync.close();
    a.store.getState().toggleBookmark(1, 1);
    a.store.getState().toggleBookmark(2, 255);
    a.sync = await a.open();
    await converge(a, b);
    expect([saved(a), saved(b)]).toEqual([["2:255"], ["2:255"]]);
  });

  it("works on localStorage alone", async () => {
    const { device } = world();
    const storage = new LocalStorageSyncStorage({ storage: memoryStorage() });
    const a = await device({}, storage);
    await a.sync.create("Laptop");
    await a.sync.sync();
    a.store.getState().toggleBookmark(2, 255);
    await a.sync.flush();
    await a.sync.close();
    a.sync = await a.open();
    expect(a.sync.engine.getState()).toMatchObject({ status: "ready" });
    expect(a.sync.engine.getRecord("quran", "or-set", "bookmarks")).toEqual(["2:255"]);
  });
});

describe("categories", () => {
  it("leaves a switched-off category alone and merges it when it comes back", async () => {
    const { a, b } = await twoDevices();
    await b.sync.setCategory("bookmarks", false);
    a.store.getState().toggleBookmark(2, 255);
    b.store.getState().toggleBookmark(18, 10);
    a.store.getState().setTheme("dark");
    await converge(a, b);
    expect(saved(a)).toEqual(["2:255"]);
    expect(saved(b)).toEqual(["18:10"]);
    expect(b.store.getState().theme).toBe("dark");

    await b.sync.setCategory("bookmarks", true);
    await converge(b, a);
    expect([saved(a), saved(b)]).toEqual([
      ["18:10", "2:255"],
      ["18:10", "2:255"],
    ]);
  });
});

describe("devices", () => {
  it("cuts off a revoked device but leaves its reading data", async () => {
    const { a, b } = await twoDevices({ bookmarks: [{ surah: 1, ayah: 1, createdAt: 1 }] });
    const phone = (await a.sync.engine.listDevices()).find(({ name }) => name === "Ponsel");
    await a.sync.engine.revokeDevice(phone!.deviceId);
    a.store.getState().toggleBookmark(2, 255);
    await a.sync.sync();
    await expect(b.sync.sync()).rejects.toEqual(fails("device_revoked"));
    expect(b.sync.engine.getState().status).toBe("revoked");
    expect(saved(b)).toEqual(["1:1"]);
  });

  it("keeps reading data after leaving", async () => {
    const { a, b } = await twoDevices({ bookmarks: [{ surah: 1, ayah: 1, createdAt: 1 }] });
    await b.sync.leave();
    expect(b.sync.engine.getState().status).toBe("uninitialized");
    b.store.getState().toggleBookmark(1, 1);
    await converge(a, b);
    expect([saved(a), saved(b)]).toEqual([["1:1"], []]);
  });
});

describe("account backup", () => {
  it("restores on a new device from the envelope and passphrase", async () => {
    const { device, a, b } = await twoDevices();
    read(a, 2, 255);
    a.store.getState().toggleBookmark(2, 255);
    await a.sync.sync();
    const vaultBefore = a.sync.engine.getState().vaultId;
    const { backup, uploaded } = await a.sync.linkAccount({
      email: "pembaca@example.com",
      passphrase: PASSPHRASE,
    });
    expect(uploaded).toBe(false);
    expect(a.sync.engine.getState()).toMatchObject({
      vaultId: vaultBefore,
      account: { email: "pembaca@example.com" },
    });

    const file = JSON.stringify(backup);
    const envelope: unknown = JSON.parse(file);
    if (!isEncryptedAccountBackup(envelope)) throw new Error("Invalid serialized backup");
    const tablet = await device();
    await expect(
      tablet.sync.restoreFromAccountBackup(envelope, "passphrase yang salah", "Tablet"),
    ).rejects.toEqual(fails("decrypt_failed"));
    await tablet.sync.restoreFromAccountBackup(envelope, PASSPHRASE, "Tablet");
    await converge(tablet, b);
    expect(saved(tablet)).toEqual(["2:255"]);
    expect(position(tablet)).toBe("2:255");
  });

  it("uploads with an access token, and asks a paired device for the phrase", async () => {
    const { b, recoveryPhrase } = await twoDevices();
    const account = { email: "pembaca@example.com", passphrase: PASSPHRASE };
    await expect(b.sync.linkAccount(account)).rejects.toEqual(fails("recovery_phrase_required"));
    const { backup, uploaded } = await b.sync.linkAccount({
      ...account,
      recoveryPhrase,
      accessToken: "token-1",
    });
    expect(uploaded).toBe(true);
    expect(await b.transport.fetchAccountBackup?.("token-1")).toEqual(backup);
  });
});

describe("privacy", () => {
  it("shows the relay no names, ayat or settings", async () => {
    const { relay, a, recoveryPhrase } = await twoDevices();
    a.store.getState().toggleBookmark(2, 255);
    await a.sync.sync();
    const seen = JSON.stringify(relay.inspect(a.sync.engine.getState().vaultId!));
    expect(seen).not.toMatch(/2:255|bookmarks|Laptop|Ponsel|theme/);
    expect(seen).not.toContain(recoveryPhrase);
  });
});

describe("send to device", () => {
  it("travels with the reader's sync without touching their data", async () => {
    const { a, b } = await twoDevices({ bookmarks: [{ surah: 1, ayah: 1, createdAt: 1 }] });
    const before = b.store.getState().bookmarks;

    const { id } = await sendToDevice(a.sync.engine, "quran", {
      content: "https://quran.efektif.app/surah/2/",
    });
    await converge(a, b);
    expect(readInbox(b.sync.engine, "quran")).toMatchObject([
      { id, kind: "url", fromDeviceName: "Laptop" },
    ]);
    expect(b.store.getState().bookmarks).toEqual(before);

    await dismissSend(b.sync.engine, "quran", id);
    await converge(b, a);
    expect(a.sync.engine.getRecord("quran", "lww", "send")).toEqual({});
  });
});

describe("khatam plan", () => {
  const plan = createPlan({ targetDays: 30, today: TODAY, now: 1_000, id: "plan-1" });
  const readTo = (device: Device, page: number) => {
    const current = device.store.getState().khatamPlan;
    if (current) device.store.getState().setKhatamPlan(recordUpTo(current, page, TODAY));
  };
  const pages = (device: Device) => device.store.getState().khatamPlan?.currentPage;

  it("reaches a paired device", async () => {
    const { a, b } = await twoDevices({ khatamPlan: plan });
    expect(b.store.getState().khatamPlan).toEqual(plan);
    readTo(b, 12);
    await converge(a, b);
    expect(pages(a)).toBe(12);
  });

  it("converges without lowering progress when the lower device writes last", async () => {
    const { a, b } = await twoDevices({ khatamPlan: plan });
    a.cable.plugged = false;
    b.cable.plugged = false;
    readTo(a, 20);
    await a.sync.flush();
    readTo(b, 5);
    await b.sync.flush();
    a.cable.plugged = true;
    b.cable.plugged = true;
    await converge(a, b);
    await converge(a, b);
    expect([pages(a), pages(b)]).toEqual([20, 20]);
    expect(a.store.getState().khatamPlan).toEqual(b.store.getState().khatamPlan);
  });
});

describe("notes and tags", () => {
  const note = (device: Device, key = "2:255") => device.store.getState().notes[key]?.text;
  const tags = (device: Device, key = "2:255") => device.store.getState().tags[key];
  const write = (device: Device, text: string) => device.store.getState().setNote(2, 255, text);
  const label = (device: Device, ...list: string[]) =>
    device.store.getState().setTags(2, 255, list);

  async function withNotes(first: Partial<QuranState> = {}, second: Partial<QuranState> = {}) {
    const pairOf = await twoDevices(first, second);
    await pairOf.a.sync.setCategory("notes", true);
    // The second device has to hold the first one's notes when it merges.
    await converge(pairOf.a, pairOf.b);
    await pairOf.b.sync.setCategory("notes", true);
    await converge(pairOf.a, pairOf.b);
    return pairOf;
  }

  // Ahead of every stamp an earlier step left behind, so faked time decides.
  let clock = Date.now();

  /** Both offline; `first` acts, then `second` a moment later; then both reconnect. */
  async function concurrently(a: Device, b: Device, first: () => void, second: () => void) {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const start = (clock = Math.max(clock, Date.now()) + 10_000);
      a.cable.plugged = false;
      b.cable.plugged = false;
      vi.setSystemTime(start + 100);
      first();
      await a.sync.flush();
      vi.setSystemTime(start + 200);
      second();
      await b.sync.flush();
      vi.setSystemTime(start + 300);
      a.cable.plugged = true;
      b.cable.plugged = true;
      await converge(a, b);
    } finally {
      vi.useRealTimers();
    }
  }

  it("stay on the device until the category is switched on", async () => {
    const { a, b } = await twoDevices();
    write(a, "Rahasia");
    label(a, "doa");
    await converge(a, b);
    expect([note(b), tags(b)]).toEqual([undefined, undefined]);
    expect(a.sync.engine.getRecord("quran", "lww", "ayah-notes")).toBeNull();
    expect(a.sync.engine.getRecord("quran", "or-set", "ayah-tags")).toBeNull();
  });

  it("join what both devices wrote, keeping the later note", async () => {
    const { a, b } = await withNotes(
      {
        notes: { "2:255": { text: "lama", updatedAt: 1 }, "1:1": { text: "a", updatedAt: 1 } },
        tags: { "2:255": ["doa"] },
      },
      {
        notes: { "2:255": { text: "baru", updatedAt: 2 }, "1:2": { text: "b", updatedAt: 1 } },
        tags: { "2:255": ["doa", "hafalan"] },
      },
    );
    for (const device of [a, b]) {
      expect([note(device), note(device, "1:1"), note(device, "1:2")]).toEqual(["baru", "a", "b"]);
      expect(tags(device)).toEqual(["doa", "hafalan"]);
    }
  });

  it("converge on the later of two concurrent edits", async () => {
    const { a, b } = await withNotes();
    write(a, "awal");
    await converge(a, b);
    await concurrently(
      a,
      b,
      () => write(a, "dari laptop"),
      () => write(b, "dari ponsel"),
    );
    expect([note(a), note(b)]).toEqual(["dari ponsel", "dari ponsel"]);
  });

  it("carry a deletion as a tombstone, unless the note was rewritten later", async () => {
    const { a, b } = await withNotes();
    write(a, "awal");
    await converge(a, b);
    await concurrently(
      a,
      b,
      () => write(a, "diubah"),
      () => write(b, ""),
    );
    expect([note(a), note(b)]).toEqual([undefined, undefined]);
    expect(a.sync.engine.getRecord("quran", "lww", "ayah-notes")).toEqual({});

    write(a, "lagi");
    await converge(a, b);
    await concurrently(
      a,
      b,
      () => write(a, ""),
      () => write(b, "ditulis ulang"),
    );
    expect([note(a), note(b)]).toEqual(["ditulis ulang", "ditulis ulang"]);
  });

  it("merge tags as an observed-remove set", async () => {
    const { a, b } = await withNotes();
    label(a, "doa", "lama");
    await converge(a, b);
    await concurrently(
      a,
      b,
      () => label(a, "doa", "hafalan"),
      () => label(b, "doa", "lama", "hafalan", "tadabbur"),
    );
    expect(tags(a)).toEqual(["doa", "hafalan", "tadabbur"]);
    expect(tags(b)).toEqual(tags(a));
    // The same tag added on both sides is one value, and one removal ends it.
    expect(a.sync.engine.getRecord("quran", "or-set", "ayah-tags")).toHaveLength(3);
    label(b, "doa", "tadabbur");
    await converge(b, a);
    expect([tags(a), tags(b)]).toEqual([
      ["doa", "tadabbur"],
      ["doa", "tadabbur"],
    ]);
  });

  it("merge again after being switched off, without touching other data", async () => {
    const { a, b } = await withNotes({ bookmarks: [{ surah: 1, ayah: 1, createdAt: 1 }] });
    await b.sync.setCategory("notes", false);
    write(a, "dari a");
    b.store.getState().setNote(1, 1, "dari b");
    await converge(a, b);
    expect([note(b), note(a, "1:1")]).toEqual([undefined, undefined]);
    await b.sync.setCategory("notes", true);
    await converge(b, a);
    for (const device of [a, b]) {
      expect([note(device), note(device, "1:1")]).toEqual(["dari a", "dari b"]);
      expect(saved(device)).toEqual(["1:1"]);
    }
  });

  it("never reach the relay in the clear", async () => {
    const { relay, a } = await withNotes();
    write(a, "renungan-rahasia");
    label(a, "tag-rahasia");
    await a.sync.sync();
    const seen = JSON.stringify(relay.inspect(a.sync.engine.getState().vaultId!));
    expect(seen).not.toMatch(/rahasia|ayah-notes|ayah-tags|2:255/);
  });
});

describe("settings saved before notes existed", () => {
  it("keeps the reader's choices and agreements, with notes and review off", () => {
    const storage = memoryStorage();
    const shadow = { bookmarks: { "1:1": 1 }, progress: null, settings: null };
    storage.setItem(
      "quran-sync",
      JSON.stringify({
        enabled: true,
        categories: { bookmarks: false, progress: true, settings: false },
        shadow,
      }),
    );
    expect(createSyncSettings(storage).get()).toMatchObject({
      enabled: true,
      categories: {
        bookmarks: false,
        progress: true,
        settings: false,
        notes: false,
        review: false,
      },
      shadow: { ...shadow, notes: null, review: null },
    });
  });

  it("migrates settings saved before review existed without resetting notes", () => {
    const storage = memoryStorage();
    const shadow = {
      bookmarks: { "1:1": 1 },
      progress: null,
      settings: null,
      notes: { notes: { "1:1": { text: "ok", updatedAt: 1 } }, tags: ["1:1 doa"] },
    };
    storage.setItem(
      "quran-sync",
      JSON.stringify({
        enabled: true,
        categories: { bookmarks: true, progress: true, settings: false, notes: true },
        shadow,
      }),
    );
    expect(createSyncSettings(storage).get()).toMatchObject({
      enabled: true,
      categories: { bookmarks: true, progress: true, settings: false, notes: true, review: false },
      shadow: { ...shadow, review: null },
    });

    // Malformed review shadow falls back cleanly.
    storage.setItem(
      "quran-sync",
      JSON.stringify({ enabled: true, shadow: { ...shadow, review: { "999:9": "bad" } } }),
    );
    expect(createSyncSettings(storage).get().shadow).toEqual(EMPTY_SHADOW);
  });
});

describe("review schedule", () => {
  const active = (device: Device) => activeSchedule(device.reviewStore.read());

  async function withReview(
    first: ReviewRecords = {},
    second: ReviewRecords = {},
    firstState: Partial<QuranState> = {},
    secondState: Partial<QuranState> = {},
  ) {
    const { relay, device } = world();
    const a = await device(firstState, new MemorySyncStorage(), first);
    await a.sync.create("Laptop");
    await a.sync.sync();
    const b = await device(secondState, new MemorySyncStorage(), second);
    await pair(a, b);
    await converge(a, b);
    await a.sync.setCategory("review", true);
    await converge(a, b);
    await b.sync.setCategory("review", true);
    await converge(a, b);
    return { relay, device, a, b };
  }

  it("stays local until opted in (default false)", async () => {
    const { a, b } = await twoDevices();
    a.reviewStore.write(enrollRecords({}, ["2:255"], TODAY, 1_000));
    await converge(a, b);
    expect(active(b)).toEqual({});
    expect(a.sync.engine.getRecord("quran", "lww", REVIEW_RECORD)).toBeNull();
  });

  it("joins schedules on opt-in and resolves conflicts deterministically", async () => {
    const aInitial = (() => {
      const enrolled = enrollRecords({}, ["1:1", "2:255"], TODAY, 1_000);
      const rated = rateRecord(enrolled, "2:255", "good", TODAY, 2_000);
      if (rated._tag !== "Rated") throw new Error(rated._tag);
      return rated.records;
    })();
    const bInitial = (() => {
      const enrolled = enrollRecords({}, ["2:255", "3:1"], TODAY, 1_000);
      const rated = rateRecord(enrolled, "2:255", "easy", "2026-12-30", 1_500);
      if (rated._tag !== "Rated") throw new Error(rated._tag);
      return rated.records;
    })();

    const { a, b } = await withReview(aInitial, bInitial);
    for (const device of [a, b]) {
      expect(Object.keys(active(device)).sort()).toEqual(["1:1", "2:255", "3:1"]);
      // Latest reviewed day ("2026-12-30") wins over earlier reviewed ("2026-12-29") even with lower updatedAt.
      expect(active(device)["2:255"]).toMatchObject({ step: 2, reviewed: "2026-12-30" });
    }
  });

  it("converges to CRDT winner even when the older rating writes last", async () => {
    const { a, b } = await withReview(enrollRecords({}, ["2:255"], TODAY, 1_000));
    a.cable.plugged = false;
    b.cable.plugged = false;

    const aRated = rateRecord(a.reviewStore.read(), "2:255", "easy", "2026-12-31", 2_000);
    if (aRated._tag !== "Rated") throw new Error(aRated._tag);
    a.reviewStore.write(aRated.records);
    await a.sync.flush();

    // Device B writes later in wall time with an earlier review day.
    const bRated = rateRecord(b.reviewStore.read(), "2:255", "again", TODAY, 3_000);
    if (bRated._tag !== "Rated") throw new Error(bRated._tag);
    b.reviewStore.write(bRated.records);
    await b.sync.flush();

    a.cable.plugged = true;
    b.cable.plugged = true;
    await converge(a, b);
    await converge(a, b);

    for (const device of [a, b]) {
      expect(active(device)["2:255"]).toMatchObject({
        step: 2,
        reviewed: "2026-12-31",
        due: "2027-01-07",
      });
    }
  });

  it("propagates unenroll tombstones and lets newer restore beat older tombstone", async () => {
    const { a, b } = await withReview(enrollRecords({}, ["1:1", "2:255"], TODAY, 1_000));
    const removedEntry = active(a)["2:255"];
    b.reviewStore.write(unenrollRecord(b.reviewStore.read(), "2:255", 2_000));
    await converge(b, a);
    expect(Object.keys(active(a))).toEqual(["1:1"]);
    expect(Object.keys(active(b))).toEqual(["1:1"]);

    // Restore on A beats the tombstone with a newer timestamp.
    a.reviewStore.write(restoreRecord(a.reviewStore.read(), "2:255", removedEntry, 3_000));
    await converge(a, b);
    expect(Object.keys(active(a)).sort()).toEqual(["1:1", "2:255"]);
    expect(Object.keys(active(b)).sort()).toEqual(["1:1", "2:255"]);
  });

  it("guards against wiping the vault when a device boots with empty review storage", async () => {
    const { a, b } = await withReview(enrollRecords({}, ["1:1", "2:255"], TODAY, 1_000));
    expect(Object.keys(active(b)).sort()).toEqual(["1:1", "2:255"]);

    // Simulate cleared review storage while quran-sync shadow still remembers the prior agreement.
    await b.sync.close();
    b.reviewStore.write({});
    b.sync = await b.open();
    await converge(b, a);

    expect(Object.keys(active(a)).sort()).toEqual(["1:1", "2:255"]);
    expect(Object.keys(active(b)).sort()).toEqual(["1:1", "2:255"]);
  });

  it("guardBootShadow clears shadow.review only when review storage is missing or unreadable", () => {
    const storage = memoryStorage();
    const settings = createSyncSettings(storage);
    const records = enrollRecords({}, ["1:1"], TODAY, 1_000);
    settings.update({
      enabled: true,
      categories: { bookmarks: true, progress: true, settings: true, notes: false, review: true },
      shadow: {
        ...EMPTY_SHADOW,
        bookmarks: { "1:1": 1 },
        review: records,
      },
    });
    storage.setItem(STORE_STORAGE_KEY, JSON.stringify({ state: { notes: {} } }));

    // Missing review key resets only shadow.review.
    guardBootShadow(storage, settings);
    expect(settings.get().shadow.bookmarks).toEqual({ "1:1": 1 });
    expect(settings.get().shadow.review).toBeNull();

    // Unreadable review key resets shadow.review.
    settings.update({ shadow: { ...settings.get().shadow, review: records } });
    storage.setItem(REVIEW_STORAGE_KEY, "{broken");
    guardBootShadow(storage, settings);
    expect(settings.get().shadow.review).toBeNull();

    // Valid review key keeps shadow.review intact.
    settings.update({ shadow: { ...settings.get().shadow, review: records } });
    storage.setItem(REVIEW_STORAGE_KEY, serializeReviewRecords(records));
    guardBootShadow(storage, settings);
    expect(settings.get().shadow.review).toEqual(records);
  });

  it("never exposes review schedule keys or metadata to the relay in plaintext", async () => {
    const { relay, a } = await withReview(enrollRecords({}, ["2:255"], TODAY, 1_000));
    await a.sync.sync();
    const seen = JSON.stringify(relay.inspect(a.sync.engine.getState().vaultId!));
    expect(seen).not.toMatch(/review-schedule|2:255|2026-12-29/);
  });
});
