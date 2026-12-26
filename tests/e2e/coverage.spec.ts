import { expect, test, type Page } from "@playwright/test";

// The service worker would answer /data requests before page.route can fail them.
test.use({ serviceWorkers: "block" });

const PITI_URL = process.env.NEXT_PUBLIC_SUPPORT_PITI_URL;

/** The store has loaded, so hydration-gated UI and shortcuts are ready. */
async function openHome(page: Page) {
  await page.goto("/");
  await page
    .locator("main")
    .getByRole("link", { name: /jadwal sholat/i })
    .waitFor();
  const dismiss = page.getByRole("button", { name: "Tutup pengingat" });
  if (await dismiss.isVisible()) await dismiss.click();
}

for (const [query, option, url, heading] of [
  ["2:255", /Al-Baqara/, /\/surah\/2\/\?ayat=255/, /2\. Al-Baqara/],
  ["Yasin", /Yaseen/, /\/surah\/36\/$/, /36\. Yaseen/],
] as const) {
  test(`searching "${query}" from home jumps straight there`, async ({ page }) => {
    await openHome(page);
    await page.keyboard.press("/");
    const dialog = page.getByRole("dialog", { name: "Pencarian ayat" });
    await dialog.getByRole("combobox").fill(query);
    await expect(dialog.getByRole("option").first()).toContainText(option);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(url);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  });
}

test("arrows pick a search result and Escape returns focus to the trigger", async ({ page }) => {
  await openHome(page);
  const trigger = page.getByRole("button", { name: "Cari ayat atau surah" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Pencarian ayat" });
  await dialog.getByRole("combobox").fill("Allah");
  const options = dialog.getByRole("option");
  await expect(options.nth(1)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("J and K move between ayat in mushaf mode", async ({ page }) => {
  await page.goto("/surah/2/?ayat=5");
  await expect(page.locator("#ayah-2-5")).toBeInViewport();
  const top = (ayah: number) =>
    page.locator(`#ayah-2-${ayah}`).evaluate((el) => el.getBoundingClientRect().top);
  const start = await top(5);
  await page.keyboard.press("j");
  await expect.poll(async () => Math.abs((await top(6)) - start)).toBeLessThan(3);
  await page.keyboard.press("k");
  await expect.poll(async () => Math.abs((await top(5)) - start)).toBeLessThan(3);
});

test("a bookmark survives a reload, and removal can be undone and persists", async ({ page }) => {
  await page.goto("/surah/112/");
  await page.getByRole("button", { name: "Bookmark ayat ini" }).first().click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Tersimpan, hapus bookmark ayat ini" }),
  ).toBeVisible();

  await page.goto("/bookmarks/");
  await page.reload();
  const entry = page.getByRole("link", { name: "Buka Al-Ikhlaas ayat 1" });
  const remove = page.getByRole("button", { name: "Hapus bookmark Al-Ikhlaas ayat 1" });
  await remove.click();
  await page.getByRole("button", { name: "Urungkan" }).click();
  await page.reload();
  await expect(entry).toBeVisible();
  await remove.click();
  await page.reload();
  await expect(page.getByText("Belum ada bookmark")).toBeVisible();
});

test("theme and translation settings apply and persist", async ({ page }) => {
  await page.goto("/surah/112/");
  await page.getByRole("button", { name: "Aktifkan mode gelap" }).click();
  await page.getByRole("button", { name: "Pengaturan" }).click();
  await page.getByRole("group", { name: "Terjemahan Inggris" }).getByRole("radio").nth(1).check();
  await page
    .getByRole("group", { name: "Terjemahan Indonesia" })
    .getByRole("radio", { name: "Sembunyikan" })
    .check();
  const english = page.locator("article").first().locator("p[lang=en]");
  await expect(english).toBeVisible();

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Aktifkan mode terang" })).toBeVisible();
  await expect(english).toBeVisible();
  await expect(page.locator("article").first().locator("p")).toHaveCount(3);
});

test("a failed offline download is reported", async ({ page }) => {
  await page.route("**/data/surah/50.json", (route) => route.abort());
  await openHome(page);
  await page.getByRole("button", { name: "Pengaturan" }).click();
  await page.getByRole("button", { name: /Unduh semua data/ }).click();
  await expect(page.getByRole("button", { name: "Unduhan gagal. Coba lagi" })).toBeEnabled();
});

test("a failed search index can be retried", async ({ page }) => {
  await page.route("**/data/search-index.json", (route) => route.abort());
  await openHome(page);
  await page.keyboard.press("/");
  const dialog = page.getByRole("dialog", { name: "Pencarian ayat" });
  await dialog.getByRole("combobox").fill("cahaya");
  await expect(dialog.getByText("Pencarian teks gagal dimuat")).toBeVisible();
  await page.unroute("**/data/search-index.json");
  await dialog.getByRole("button", { name: "Coba lagi" }).click();
  await expect(
    dialog.getByRole("group", { name: "Ayat" }).getByRole("option").first(),
  ).toBeVisible();
  await expect(dialog.getByRole("combobox")).toBeFocused();
});

test("audio retry requests the file again and the player can be closed", async ({ page }) => {
  let requests = 0;
  await page.route("https://everyayah.com/**", (route) => {
    requests += 1;
    return route.abort();
  });
  await page.goto("/surah/1/");
  await page.getByRole("button", { name: "Putar audio ayat 1" }).click();
  const player = page.getByRole("region", { name: "Pemutar audio" });
  await expect(player.getByRole("alert")).toBeVisible();
  const before = requests;
  await player.getByRole("button", { name: "Coba lagi" }).click();
  await expect.poll(() => requests).toBeGreaterThan(before);
  await player.getByRole("button", { name: "Tutup pemutar" }).click();
  await expect(player).toBeHidden();
});

test("support dialog links out and closes by button, backdrop or Escape", async ({ page }) => {
  await openHome(page);
  const trigger = page.getByRole("button", { name: "Dukung infrastruktur" });
  await expect(trigger).toHaveCount(1);
  await expect(page.locator("footer").getByRole("button")).toHaveCount(1);
  const dialog = page.getByRole("dialog", { name: "Sedekah infrastruktur" });

  await trigger.click();
  await expect(dialog.getByRole("link", { name: /Telegram/ })).toHaveAttribute(
    "href",
    /^https:\/\/t\.me\//,
  );
  const piti = dialog.getByRole("link", { name: /Piti\.id/ });
  // Build-time variable: the option is hidden when it was not set for the build.
  if (PITI_URL) await expect(piti).toHaveAttribute("href", PITI_URL);
  else await expect(piti).toHaveCount(0);

  // Padding inside the panel is not the backdrop.
  await dialog.getByRole("heading").click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Tutup" }).click();
  await expect(dialog).toBeHidden();
  await trigger.click();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

for (const [width, height] of [
  [360, 740],
  [390, 844],
  [1280, 800],
] as const) {
  test(`every page fits a ${width}px viewport in both reader modes`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const fits = async (label: string) => {
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, label).toBeLessThanOrEqual(0);
    };
    for (const path of ["/", "/surah/2/", "/juz/30/", "/bookmarks/", "/sholat/", "/changelog/"]) {
      await page.goto(path);
      await fits(path);
    }
    // Seed Scroll mode before loading: the mode toggle sits in the header area
    // that Playwright would scroll to on click, leaving the deep-linked ayah.
    await page.evaluate(() => {
      const raw = localStorage.getItem("quran-store");
      const parsed = raw ? JSON.parse(raw) : { state: {}, version: 0 };
      parsed.state = { ...parsed.state, readingMode: "pager" };
      localStorage.setItem("quran-store", JSON.stringify(parsed));
    });
    await page.goto("/surah/2/?ayat=282");
    await expect(page.getByRole("region", { name: "Ayat 282", exact: true })).toBeInViewport();
    await expect(page.getByText("282 / 286", { exact: true })).toBeVisible();
    await fits("scroll mode");
  });
}
