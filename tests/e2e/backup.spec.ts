import { readFile } from "node:fs/promises";

import { expect, test, type Download, type Page } from "@playwright/test";

const storeKey = "quran-store";
const reviewKey = "quran-review-schedule";
const syncKey = "quran-sync";
const local = {
  bookmarks: [
    { surah: 1, ayah: 1, createdAt: 1 },
    { surah: 1, ayah: 3, createdAt: 3 },
  ],
  notes: { "1:1": { text: "Catatan lokal", updatedAt: 1 } },
  tags: { "1:1": ["doa"] },
  khatams: { "1": [[1, 4]] },
  location: { label: "Lokasi pribadi", latitude: -6, longitude: 107, timezone: "Asia/Jakarta" },
};
const reviewEntry = { step: 0, due: "2026-12-31", reviewed: null, updatedAt: 5 };
const schedule = { version: 1, entries: { "1:1": reviewEntry }, tombstones: { "1:3": 20 } };
const syncSettings = { enabled: false, relayUrl: "https://private-relay.example" };
const incoming = {
  format: "efektif.quran-backup/v1",
  version: 1,
  bookmarks: [
    { surah: 1, ayah: 1, createdAt: 11 },
    { surah: 1, ayah: 2, createdAt: 12 },
  ],
  notes: {
    "1:1": { text: "Catatan lebih baru", updatedAt: 8 },
    "1:2": { text: "Catatan dari cadangan", updatedAt: 10 },
  },
  khatams: { "1": [[3, 7]], "2": [] },
  review: {
    version: 1,
    entries: { "1:2": reviewEntry, "1:3": reviewEntry },
    tombstones: { "1:1": 10 },
  },
};

async function seed(page: Page) {
  await page.addInitScript(
    ({ values, storeKey }) => {
      if (localStorage.getItem(storeKey) !== null) return;
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    },
    {
      values: {
        [storeKey]: JSON.stringify({ version: 0, state: local }),
        [reviewKey]: JSON.stringify(schedule),
        [syncKey]: JSON.stringify(syncSettings),
      },
      storeKey,
    },
  );
}

async function snapshot(page: Page) {
  return page.evaluate(
    (keys) => keys.map((key) => localStorage.getItem(key)),
    [storeKey, reviewKey, syncKey],
  );
}

async function readDownload(download: Download) {
  const path = await download.path();
  if (!path) throw new Error("Missing download file");
  return readFile(path, "utf8");
}

const downloadBackup = (page: Page) => page.getByRole("button", { name: "Unduh cadangan (JSON)" });
const preview = (page: Page) => page.getByRole("dialog", { name: "Pratinjau pemulihan" });

async function selectFile(page: Page, buffer: Buffer) {
  const selecting = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Pulihkan dari file (JSON)" }).click();
  await (await selecting).setFiles({ name: "cadangan.json", mimeType: "application/json", buffer });
}

test.use({ timezoneId: "Asia/Jakarta", serviceWorkers: "block" });

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`local backup and reminder at ${viewport.width}px`, () => {
    test.use({ viewport });

    test("opens the section from settings and downloads only the allowed JSON data", async ({
      page,
    }) => {
      await seed(page);
      await page.goto("/changelog/");
      await page.getByRole("button", { name: "Pengaturan" }).click();
      await page.getByRole("link", { name: "Cadangan & pengingat" }).click();
      await expect(page).toHaveURL(/\/bookmarks\/#cadangan$/);
      await expect(page.getByRole("heading", { name: "Cadangan lokal" })).toBeInViewport();
      const downloading = page.waitForEvent("download");
      await downloadBackup(page).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe("cadangan-quran.json");
      expect(JSON.parse(await readDownload(download))).toEqual({
        format: incoming.format,
        version: 1,
        bookmarks: local.bookmarks,
        notes: local.notes,
        khatams: local.khatams,
        review: schedule,
      });
    });

    test("previews, cancels with Escape, then restores into both open tabs", async ({
      page,
      context,
    }) => {
      await seed(page);
      await page.goto("/bookmarks/");
      const other = await context.newPage();
      await other.goto("/bookmarks/");
      await expect(downloadBackup(other)).toBeEnabled();

      const before = await snapshot(page);
      const buffer = Buffer.from(JSON.stringify(incoming));
      await selectFile(page, buffer);
      const dialog = preview(page);
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Batal" })).toBeFocused();
      await expect(dialog.getByRole("row", { name: /Bookmark/ }).getByRole("cell")).toHaveText([
        "1",
        "0",
        "1",
      ]);
      await expect(dialog.getByRole("row", { name: /Catatan/ }).getByRole("cell")).toHaveText([
        "1",
        "1",
        "0",
      ]);
      await expect(dialog.getByRole("row", { name: /Siklus khatam/ }).getByRole("cell")).toHaveText(
        ["1", "1", "0"],
      );
      await expect(
        dialog.getByRole("row", { name: /Jadwal Murajaah/ }).getByRole("cell"),
      ).toHaveText(["1", "1", "1"]);
      await expect(dialog.getByText("1 ayat akan dikeluarkan dari jadwal Murajaah.")).toBeVisible();
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await snapshot(page)).toEqual(before);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("button", { name: "Pulihkan dari file (JSON)" })).toBeFocused();
      expect(await snapshot(page)).toEqual(before);

      await selectFile(page, buffer);
      await dialog.getByRole("button", { name: "Gabungkan cadangan" }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText("Cadangan berhasil digabungkan.")).toBeVisible();
      for (const tab of [page, other]) {
        await expect(tab.getByRole("link", { name: "Buka Al-Faatiha ayat 2" })).toBeVisible();
        await expect(tab.getByRole("link", { name: "Buka Al-Faatiha ayat 3" })).toBeVisible();
        await expect(tab.getByText("Catatan lebih baru")).toBeVisible();
        await expect(
          tab.getByRole("button", { name: "Jadwalkan Al-Faatiha ayat 1", exact: true }),
        ).toBeVisible();
        await expect(
          tab.getByRole("button", { name: "Keluarkan dari jadwal Al-Faatiha ayat 2" }),
        ).toBeVisible();
      }
      const [restored, storedReview, currentSync] = await snapshot(page);
      expect(JSON.parse(restored ?? "null")).toMatchObject({
        state: {
          bookmarks: [...local.bookmarks, incoming.bookmarks[1]],
          notes: incoming.notes,
          khatams: { "1": [[1, 7]], "2": [] },
          location: local.location,
          tags: local.tags,
        },
      });
      expect(JSON.parse(storedReview ?? "null")).toEqual({
        version: 1,
        entries: { "1:2": reviewEntry },
        tombstones: { "1:1": 10, "1:3": 20 },
      });
      expect(currentSync).toBe(before[2]);
    });

    test("rejects corrupt, partially invalid, and oversized backups without writes", async ({
      page,
    }) => {
      await seed(page);
      await page.goto("/bookmarks/");
      const before = await snapshot(page);
      for (const [buffer, error] of [
        [Buffer.from("{"), "File cadangan rusak atau tidak valid."],
        [
          Buffer.from(
            JSON.stringify({
              ...incoming,
              notes: { "1:9": { text: "Invalid ayah", updatedAt: 1 } },
            }),
          ),
          "File cadangan rusak atau tidak valid.",
        ],
        [Buffer.alloc(2 * 1024 * 1024 + 1), "Ukuran file melebihi batas 2 MB."],
      ] as const) {
        await selectFile(page, buffer);
        await expect(page.getByText(error, { exact: true })).toBeVisible();
        await expect(preview(page)).toBeHidden();
        expect(await snapshot(page)).toEqual(before);
      }
    });

    test("downloads a daily .ics at the selected local time", async ({ page }) => {
      await page.clock.setFixedTime(new Date("2026-12-31T23:00:00+07:00"));
      await page.goto("/bookmarks/");
      await page.getByLabel("Jam pengingat").fill("06:45");
      const downloading = page.waitForEvent("download");
      await page.getByRole("button", { name: "Unduh pengingat (.ics)" }).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe("pengingat-murajaah.ics");
      const content = await readDownload(download);
      expect(content).toContain("DTSTART:20270101T064500\r\nRRULE:FREQ=DAILY\r\n");
      expect(content).toContain("URL:https://quran.efektif.app/bookmarks/\r\n");
      expect(content).toContain("ACTION:DISPLAY\r\nTRIGGER:PT0S\r\n");
      expect(content.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    });
  });
}

test("refreshes a stale preview after another tab edits the affected data", async ({
  page,
  context,
}) => {
  await seed(page);
  await page.goto("/bookmarks/");
  await selectFile(page, Buffer.from(JSON.stringify(incoming)));

  const other = await context.newPage();
  await other.goto("/bookmarks/");
  await other.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [
      storeKey,
      JSON.stringify({
        version: 0,
        state: { ...local, bookmarks: [...local.bookmarks, incoming.bookmarks[1]] },
      }),
    ],
  );
  await expect(page.getByRole("link", { name: "Buka Al-Faatiha ayat 2" })).toBeAttached();

  const dialog = preview(page);
  await dialog.getByRole("button", { name: "Gabungkan cadangan" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    "Data berubah. Periksa pratinjau terbaru sebelum menggabungkan.",
  );
  await expect(dialog.getByRole("row", { name: /Bookmark/ }).getByRole("cell")).toHaveText([
    "0",
    "0",
    "2",
  ]);
  const [saved] = await snapshot(page);
  expect(JSON.parse(saved ?? "null")).toMatchObject({ state: { notes: local.notes } });
  await dialog.getByRole("button", { name: "Gabungkan cadangan" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Catatan lebih baru")).toBeVisible();
});

test("the backup section and preview fit at 320px without moving the page", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => {
    let cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if ("value" in entry && typeof entry.value === "number") cls += entry.value;
      }
      document.documentElement.dataset.backupCls = String(cls);
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/bookmarks/#cadangan");
  await expect(downloadBackup(page)).toBeEnabled();
  const region = page.getByRole("region", { name: "Cadangan lokal" });
  const sectionBefore = await region.boundingBox();
  const empty = page.getByText("Belum ada bookmark.");
  const emptyBefore = await empty.boundingBox();
  await selectFile(page, Buffer.from(JSON.stringify(incoming)));
  const dialog = preview(page);
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await region.boundingBox()).toEqual(sectionBefore);
  expect(await empty.boundingBox()).toEqual(emptyBefore);
  const cls = await page.evaluate(() => Number(document.documentElement.dataset.backupCls ?? 0));
  expect(cls).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
