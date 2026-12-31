import { readFile } from "node:fs/promises";

import { expect, test, type Browser, type Page } from "@playwright/test";

import { InMemoryRelay } from "../../vendor/@efektif/sync/transport/memory";

test.use({ serviceWorkers: "block" });

const RELAY_URL = "https://relay.test";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

/** A fresh device whose relay requests end up in `relay`. */
async function openDevice(browser: Browser, relay: InMemoryRelay): Promise<Page> {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route(`${RELAY_URL}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const { status, body } = await relay.handle({
      method: request.method(),
      path: request.url().slice(RELAY_URL.length),
      headers: request.headers(),
      body: request.postData() ?? "",
    });
    return route.fulfill({ status, body, headers: CORS, contentType: "application/json" });
  });
  const page = await context.newPage();
  await page.goto("/sync/");
  await page.getByLabel("Alamat server").fill(RELAY_URL);
  await page.getByRole("button", { name: "Simpan alamat" }).click();
  await expect(page.getByRole("button", { name: "Mulai sinkronisasi" })).toBeEnabled();
  return page;
}

async function createVault(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Mulai sinkronisasi" }).click();
  await page.getByLabel("Nama perangkat ini").fill("Laptop");
  await page.getByRole("button", { name: "Mulai sinkronisasi" }).click();
  const words = page.getByRole("list", { name: "24 kata pemulihan" });
  await expect(words.getByRole("listitem")).toHaveCount(24);

  // Hidden words are not in the page at all.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Unduh .txt" }).click();
  const kit = await readFile(await (await download).path(), "utf8");
  const phrase = kit.split("\n").find((line) => line.split(" ").length === 24) ?? "";
  expect(phrase).not.toBe("");
  const [first] = phrase.split(" ");
  await expect(words.getByRole("listitem").first()).not.toContainText(first);
  await page.getByRole("button", { name: "Tampilkan" }).click();
  await expect(words.getByRole("listitem").first()).toContainText(first);

  await page.getByRole("button", { name: "Sudah saya simpan" }).click();
  await expect(words).toBeHidden();
  await expect(page.getByText("Tersinkron", { exact: true })).toBeVisible();
  return phrase;
}

test("sync explains what is missing without a relay and rejects a bad address", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Pengaturan" }).click();
  await page.getByRole("link", { name: "Sinkronkan perangkatmu" }).click();
  await expect(page.getByText("Tanpa perlu daftar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mulai sinkronisasi" })).toBeDisabled();
  await page.getByLabel("Alamat server").fill("http://relay.test");
  await page.getByRole("button", { name: "Simpan alamat" }).click();
  await expect(page.getByText("harus memakai https://")).toBeVisible();
});

test("two devices pair by code, share bookmarks and one is revoked", async ({ browser }) => {
  const relay = new InMemoryRelay();
  const laptop = await openDevice(browser, relay);
  await createVault(laptop);
  await laptop.goto("/surah/1/");
  await laptop.getByRole("button", { name: "Bookmark ayat ini" }).first().click();
  await laptop.goto("/sync/");

  await laptop.getByRole("button", { name: "Buat kode" }).click();
  await expect(laptop.getByRole("img", { name: "Kode QR untuk perangkat baru" })).toBeVisible();
  const code = await laptop.getByLabel("Kode penghubung").inputValue();

  // The QR code is a link with the code in its fragment.
  const phone = await openDevice(browser, relay);
  await phone.goto("/");
  await phone.goto(`/sync/#${code}`);
  await expect(phone.getByLabel("Kode dari perangkat lama")).toHaveValue(code);
  expect(new URL(phone.url()).hash).toBe("");
  await phone.getByLabel("Nama perangkat ini").fill("Ponsel");
  await phone.getByRole("button", { name: "Hubungkan", exact: true }).click();

  const digits = phone.getByLabel(/^Kode verifikasi/);
  const sas = await digits.getAttribute("aria-label");
  await expect(laptop.getByLabel(/^Kode verifikasi/)).toHaveAttribute("aria-label", sas ?? "");
  await laptop.getByRole("button", { name: "Setujui" }).click();
  await expect(laptop.getByText("Ponsel sudah terhubung.")).toBeVisible();
  await expect(phone.getByText("Tersinkron", { exact: true })).toBeVisible();

  await phone.goto("/bookmarks/");
  await expect(phone.getByRole("link", { name: "Buka Al-Faatiha ayat 1" })).toBeVisible();

  await laptop.getByRole("button", { name: "Sinkronkan sekarang" }).click();
  const revoke = laptop.getByRole("button", { name: "Cabut akses Ponsel" });
  await revoke.click();
  const cancel = laptop.getByRole("button", { name: "Batal", exact: true });
  await expect(cancel).toBeFocused();
  await cancel.press("Enter");
  await expect(revoke).toBeFocused();
  await revoke.press("Enter");
  await laptop.getByRole("button", { name: "Cabut", exact: true }).click();
  await expect(revoke).toBeHidden();
  await phone.goto("/sync/");
  await expect(phone.getByText("Akses dicabut")).toBeVisible();
  await phone.goto("/bookmarks/");
  await expect(phone.getByRole("link", { name: "Buka Al-Faatiha ayat 1" })).toBeVisible();
});

test("an encrypted account backup restores on a new device", async ({ browser }) => {
  const relay = new InMemoryRelay();
  const laptop = await openDevice(browser, relay);
  const phrase = await createVault(laptop);

  await laptop.getByText("Buat cadangan terenkripsi").click();
  await laptop.getByLabel("Email Akun Efektif").fill("pembaca@example.com");
  await laptop.getByLabel("Frasa pemulihan (24 kata)").fill(phrase);
  await laptop.getByLabel("Passphrase baru").fill("bismillah pagi hari");
  await laptop.getByLabel("Ulangi passphrase").fill("bismillah pagi hari");
  const download = laptop.waitForEvent("download");
  await laptop.getByRole("button", { name: "Buat dan unduh cadangan" }).click();
  const file = await (await download).path();
  await expect(laptop.getByText("pembaca@example.com")).toBeVisible();

  const phone = await openDevice(browser, relay);
  await phone.getByRole("button", { name: "Hubungkan perangkat" }).click();
  await phone.getByRole("tab", { name: "Cadangan akun" }).click();
  await phone.getByLabel("Berkas cadangan").setInputFiles(file);
  await phone.getByLabel("Passphrase cadangan").fill("bismillah pagi hari");
  await phone.getByRole("button", { name: "Pulihkan dari cadangan" }).click();
  await expect(phone.getByText("Tersinkron", { exact: true })).toBeVisible();
});

test("notes stay home until switched on, then follow to a paired device", async ({ browser }) => {
  const relay = new InMemoryRelay();
  const laptop = await openDevice(browser, relay);
  await createVault(laptop);
  const toggle = (page: Page) => page.getByRole("checkbox", { name: /^Catatan & tag/ });
  await expect(toggle(laptop)).not.toBeChecked();

  await laptop.goto("/surah/1/");
  await laptop.getByRole("button", { name: "Bookmark ayat ini" }).first().click();
  await laptop.goto("/bookmarks/");
  await laptop.getByRole("button", { name: "Catatan dan tag Al-Faatiha ayat 1" }).click();
  await laptop.getByRole("textbox", { name: "Catatan" }).fill("Dibaca setiap rakaat");
  await laptop.getByRole("button", { name: "hafalan", exact: true }).click();
  await laptop.getByRole("button", { name: "Simpan" }).click();
  await laptop.goto("/sync/");

  await laptop.getByRole("button", { name: "Buat kode" }).click();
  const code = await laptop.getByLabel("Kode penghubung").inputValue();
  const phone = await openDevice(browser, relay);
  await phone.goto(`/sync/#${code}`);
  await phone.getByLabel("Nama perangkat ini").fill("Ponsel");
  await phone.getByRole("button", { name: "Hubungkan", exact: true }).click();
  await laptop.getByRole("button", { name: "Setujui" }).click();
  await expect(phone.getByText("Tersinkron", { exact: true })).toBeVisible();
  await phone.goto("/bookmarks/");
  await expect(phone.getByRole("link", { name: "Buka Al-Faatiha ayat 1" })).toBeVisible();
  await expect(phone.getByText("Dibaca setiap rakaat")).toBeHidden();

  await toggle(laptop).check();
  await laptop.getByRole("button", { name: "Sinkronkan sekarang" }).click();
  await expect(laptop.getByText("Tersinkron", { exact: true })).toBeVisible();
  await phone.goto("/sync/");
  await toggle(phone).check();
  await phone.getByRole("button", { name: "Sinkronkan sekarang" }).click();
  await expect(phone.getByText("Tersinkron", { exact: true })).toBeVisible();
  await phone.goto("/bookmarks/");
  await expect(phone.getByText("Dibaca setiap rakaat")).toBeVisible();
  await expect(phone.getByRole("button", { name: "hafalan (1)" })).toBeVisible();
});

test("review schedule stays local until opted in, syncs CRDT updates and tombstones, and fits 320px/1280px", async ({
  browser,
}) => {
  const relay = new InMemoryRelay();
  const laptop = await openDevice(browser, relay);
  await createVault(laptop);
  const toggle = (page: Page) => page.getByRole("checkbox", { name: /^Jadwal Murajaah/ });
  const reviewPanel = (page: Page) => page.getByRole("region", { name: "Murajaah Harian" });
  await expect(toggle(laptop)).not.toBeChecked();

  // Enroll an ayah on laptop while review sync is still off.
  await laptop.goto("/surah/1/");
  await laptop.getByRole("button", { name: "Bookmark ayat ini" }).first().click();
  await laptop.goto("/bookmarks/");
  await expect(reviewPanel(laptop)).not.toContainText("Sinkron jadwal:");
  await laptop.getByRole("button", { name: "Jadwalkan Al-Faatiha ayat 1", exact: true }).click();
  await expect(reviewPanel(laptop)).toContainText("1 hari ini · 1 dijadwalkan");

  // Pair phone: bookmark arrives, review schedule stays local on laptop.
  await laptop.goto("/sync/");
  await laptop.getByRole("button", { name: "Buat kode" }).click();
  const code = await laptop.getByLabel("Kode penghubung").inputValue();
  const phone = await openDevice(browser, relay);
  await phone.goto(`/sync/#${code}`);
  await phone.getByLabel("Nama perangkat ini").fill("Ponsel");
  await phone.getByRole("button", { name: "Hubungkan", exact: true }).click();
  await laptop.getByRole("button", { name: "Setujui" }).click();
  await expect(phone.getByText("Tersinkron", { exact: true })).toBeVisible();

  await phone.goto("/bookmarks/");
  await expect(reviewPanel(phone)).toContainText("0 hari ini · 0 dijadwalkan");
  await expect(reviewPanel(phone)).not.toContainText("Sinkron jadwal:");

  // Opt in on both devices: schedule syncs and calm status note appears.
  await toggle(laptop).check();
  await laptop.getByRole("button", { name: "Sinkronkan sekarang" }).click();
  await expect(laptop.getByText("Tersinkron", { exact: true })).toBeVisible();

  await phone.goto("/sync/");
  await expect(toggle(phone)).not.toBeChecked();
  await toggle(phone).check();
  await phone.getByRole("button", { name: "Sinkronkan sekarang" }).click();
  await expect(phone.getByText("Tersinkron", { exact: true })).toBeVisible();

  await phone.goto("/bookmarks/");
  await expect(reviewPanel(phone)).toContainText("1 hari ini · 1 dijadwalkan");
  await expect(reviewPanel(phone)).toContainText("Sinkron jadwal:");

  // Unscheduling on phone propagates tombstone removal to laptop.
  await phone.getByRole("button", { name: "Keluarkan dari jadwal Al-Faatiha ayat 1" }).click();
  await expect(reviewPanel(phone)).toContainText("0 hari ini · 0 dijadwalkan");
  await phone.goto("/sync/");
  await phone.getByRole("button", { name: "Sinkronkan sekarang" }).click();
  await expect(phone.getByText("Tersinkron", { exact: true })).toBeVisible();

  await laptop.getByRole("button", { name: "Sinkronkan sekarang" }).click();
  await expect(laptop.getByText("Tersinkron", { exact: true })).toBeVisible();
  await laptop.goto("/bookmarks/");
  await expect(reviewPanel(laptop)).toContainText("0 hari ini · 0 dijadwalkan");
  await expect(reviewPanel(laptop)).toContainText("Sinkron jadwal:");

  // Zero horizontal overflow at 320px and 1280px on /bookmarks/ and /sync/.
  for (const width of [320, 1280]) {
    await laptop.setViewportSize({ width, height: 700 });
    await laptop.goto("/bookmarks/");
    await expect(reviewPanel(laptop)).toContainText("Sinkron jadwal:");
    expect(await laptop.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await laptop.goto("/sync/");
    await expect(toggle(laptop)).toBeChecked();
    expect(await laptop.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});
