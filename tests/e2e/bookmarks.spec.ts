import { expect, test } from "@playwright/test";

test("bookmark flow: save from reader, list grouped by surah, remove", async ({ page }) => {
  await page.goto("/bookmarks/");
  await expect(page.getByText("Belum ada bookmark")).toBeVisible();

  await page.goto("/surah/1/");
  await page.getByRole("button", { name: "Bookmark ayat ini" }).first().click();

  await page.goto("/bookmarks/");
  await expect(page.getByRole("heading", { name: "1. Al-Faatiha" })).toBeVisible();

  const entry = page.getByRole("link", { name: "Buka Al-Faatiha ayat 1" });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(page).toHaveURL(/\/surah\/1\/\?ayat=1/);

  await page.goto("/bookmarks/");
  await page.getByRole("button", { name: "Hapus bookmark Al-Faatiha ayat 1" }).click();
  await expect(page.getByText("Belum ada bookmark")).toBeVisible();
});

test("bookmarked surah shows an indicator in the home list", async ({ page }) => {
  await page.goto("/surah/18/");
  await page.getByRole("button", { name: "Bookmark ayat ini" }).first().click();

  await page.goto("/");
  await page
    .locator("main")
    .getByRole("link", { name: /jadwal sholat/i })
    .waitFor();
  const dismiss = page.getByRole("button", { name: "Tutup pengingat" });
  if (await dismiss.isVisible().catch(() => false)) await dismiss.click();

  const row = page.getByRole("link", { name: "Buka surah Al-Kahf" });
  await expect(row.getByLabel("Ada ayat tersimpan")).toBeVisible();
});

test("notes and tags: write, filter, search, delete and restore", async ({ page }) => {
  await page.goto("/surah/1/");
  const save = page.getByRole("button", { name: "Bookmark ayat ini", exact: true });
  await save.first().click();
  await expect(page.getByRole("button", { name: /^Tersimpan/ })).toHaveCount(1);
  await save.first().click();
  await expect(page.getByRole("button", { name: /^Tersimpan/ })).toHaveCount(2);
  // The reading view stays as calm as before.
  await expect(page.getByRole("button", { name: /catatan/i })).toHaveCount(0);

  await page.goto("/bookmarks/");
  const open = page.getByRole("button", { name: "Catatan dan tag Al-Faatiha ayat 1" });
  const dialog = page.getByRole("dialog", { name: "Al-Faatiha ayat 1" });
  const text = dialog.getByRole("textbox", { name: "Catatan" });
  await open.click();
  await expect(text).toBeFocused();

  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await open.press("Enter");

  // Escape returns focus and keeps the unsaved writing.
  await text.fill("<img src=x onerror=alert(1)> renungan pagi");
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(text).toHaveValue(/renungan pagi/);

  await dialog.getByRole("button", { name: "doa", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Tag baru" }).fill("  Subuh ");
  await dialog.getByRole("textbox", { name: "Tag baru" }).press("Enter");
  await dialog.getByRole("button", { name: "Simpan" }).click();
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();

  // Plain text, never markup.
  const note = page.getByText("<img src=x onerror=alert(1)> renungan pagi");
  await expect(note).toBeVisible();
  await expect(page.locator("main img")).toHaveCount(0);

  const filters = page.getByRole("group", { name: "Saring menurut tag" });
  await expect(filters.getByRole("button")).toHaveText(["Semua (2)", "doa (1)", "subuh (1)"]);
  const second = page.getByRole("link", { name: "Buka Al-Faatiha ayat 2" });
  await filters.getByRole("button", { name: "subuh (1)" }).click();
  await expect(second).toBeHidden();
  await filters.getByRole("button", { name: "Semua (2)" }).click();

  const search = page.getByRole("searchbox");
  await search.fill("renungan");
  await expect(second).toBeHidden();
  await search.fill("1:2");
  await expect(second).toBeVisible();
  await expect(note).toBeHidden();
  await search.fill("tidak ada");
  await expect(page.getByText("Tidak ada yang cocok.")).toBeVisible();
  await search.fill("");
  expect(new URL(page.url()).search).toBe("");

  await page.getByRole("button", { name: "Hapus catatan Al-Faatiha ayat 1" }).click();
  await expect(note).toBeHidden();
  await page.getByRole("button", { name: "Urungkan" }).click();
  await expect(note).toBeVisible();

  // Removing the bookmark keeps what was written.
  await page.getByRole("button", { name: "Hapus bookmark Al-Faatiha ayat 1" }).click();
  await expect(page.getByText("Tanpa bookmark")).toBeVisible();
  await expect(note).toBeVisible();
  await page.reload();
  await expect(note).toBeVisible();
});

for (const width of [320, 390, 1440]) {
  test(`long notes and tags fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.addInitScript(() => {
      const state = {
        bookmarks: [{ surah: 2, ayah: 282, createdAt: 1 }],
        notes: { "2:282": { text: "panjang".repeat(285), updatedAt: 1 } },
        tags: { "2:282": Array.from({ length: 8 }, (_, i) => `${i}${"w".repeat(29)}`) },
      };
      localStorage.setItem("quran-store", JSON.stringify({ state, version: 0 }));
    });
    await page.goto("/bookmarks/");
    const fits = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    await expect(
      page.getByRole("button", { name: "Hapus catatan Al-Baqara ayat 282" }),
    ).toBeVisible();
    expect(await fits()).toBe(true);
    await page.getByRole("button", { name: "Catatan dan tag Al-Baqara ayat 282" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.getByRole("button", { name: "Simpan" }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole("button", { name: "Simpan" })).toBeInViewport();
  });
}
