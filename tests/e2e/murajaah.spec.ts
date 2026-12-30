import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

interface FakeAudio extends EventTarget {
  src: string;
  paused: boolean;
}

/** Replaces Audio: nothing is downloaded, and a test ends each ayah itself. */
async function mockAudio(page: Page) {
  await page.addInitScript(() => {
    const created: FakeAudio[] = [];
    const failures = { next: false };
    class MockAudio extends EventTarget {
      paused = false;
      constructor(public src: string) {
        super();
        created.push(this);
      }
      play() {
        const failed = failures.next;
        failures.next = false;
        if (failed) return Promise.reject(new Error("offline"));
        queueMicrotask(() => this.dispatchEvent(new Event("playing")));
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
    }
    Object.assign(window, { Audio: MockAudio, mockAudio: { created, failures } });
  });
}

type MockWindow = Window & {
  mockAudio: { created: FakeAudio[]; failures: { next: boolean } };
};

const played = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as MockWindow).mockAudio.created.map((audio) =>
      Number(audio.src.slice(-7, -4)),
    ),
  );

const finishAyah = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as MockWindow).mockAudio.created.at(-1)?.dispatchEvent(new Event("ended"));
  });

const bar = (page: Page) => page.getByRole("region", { name: "Pemutar audio" });
const trigger = (page: Page) => page.getByRole("button", { name: "Murajaah: ulangi rentang ayat" });

async function startMurajaah(page: Page, from: number, to: number, loops: string) {
  await trigger(page).click();
  const dialog = page.getByRole("dialog", { name: "Murajaah" });
  await dialog.getByLabel("Sampai ayat").selectOption(String(to));
  await dialog.getByLabel("Dari ayat").selectOption(String(from));
  await dialog.getByText(loops, { exact: true }).click();
  await dialog.getByRole("button", { name: "Mulai murajaah" }).click();
  await expect(dialog).toBeHidden();
}

test("loops a range in mushaf mode, then stops and keeps the auto-advance choice", async ({
  page,
}) => {
  await mockAudio(page);
  await page.goto("/surah/1/");
  await page.getByRole("button", { name: "Dengar: Putar audio ayat 1" }).click();
  const auto = bar(page).getByLabel("Lanjut otomatis");
  await auto.uncheck();

  const height = (await bar(page).boundingBox())?.height;
  await startMurajaah(page, 3, 4, "2×");
  await expect(bar(page)).toContainText("Ayat 3–4 · 1/2");
  expect((await bar(page).boundingBox())?.height).toBe(height);
  await expect(page.getByRole("button", { name: "Ayat sebelumnya" })).toBeDisabled();

  await finishAyah(page);
  await finishAyah(page);
  await expect(bar(page)).toContainText("Ayat 3–4 · 2/2");
  await finishAyah(page);
  await finishAyah(page);
  await expect(bar(page)).toBeHidden();
  expect(await played(page)).toEqual([1, 3, 4, 3, 4]);

  await page.getByRole("button", { name: "Dengar: Putar audio ayat 2" }).click();
  await expect(auto).not.toBeChecked();
});

test("Escape closes the popover and returns focus to its button", async ({ page }) => {
  await mockAudio(page);
  await page.goto("/surah/1/");
  await page.getByRole("button", { name: "Dengar: Putar audio ayat 2" }).click();
  await trigger(page).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Murajaah" });
  await expect(dialog.getByLabel("Dari ayat")).toBeFocused();
  await expect(dialog.getByLabel("Dari ayat")).toHaveValue("2");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger(page)).toBeFocused();
});

test("retry keeps the pass; closing the player and switching surah end Murajaah", async ({
  page,
}) => {
  await mockAudio(page);
  await page.goto("/surah/1/");
  await page.getByRole("button", { name: "Dengar: Putar audio ayat 2" }).click();
  await startMurajaah(page, 2, 2, "∞");

  await page.evaluate(() => {
    (window as unknown as MockWindow).mockAudio.failures.next = true;
  });
  await finishAyah(page);
  await page.getByRole("button", { name: "Coba lagi" }).click();
  await expect(bar(page)).toContainText("Ayat 2 · 2/∞");

  await page.getByRole("button", { name: "Tutup pemutar" }).click();
  await page.getByRole("button", { name: "Dengar: Putar audio ayat 2" }).click();
  await expect(bar(page).getByLabel("Lanjut otomatis")).toBeVisible();

  await startMurajaah(page, 2, 3, "3×");
  await page.getByRole("link", { name: "Al-Baqara →" }).click();
  await expect(page).toHaveURL(/\/surah\/2\/$/);
  await expect(bar(page)).toBeHidden();
  await page.getByRole("button", { name: "Dengar: Putar audio ayat 1", exact: true }).click();
  await expect(bar(page).getByLabel("Lanjut otomatis")).toBeVisible();
});

for (const repeating of [true, false]) {
  test(`Scroll mode ${repeating ? "Murajaah does not count" : "auto-advance counts"} plan pages`, async ({
    page,
  }) => {
    await mockAudio(page);
    await page.goto("/khatam/");
    await page.getByRole("button", { name: "Mulai rencana" }).click();
    await page.getByLabel("Catat otomatis saat membaca").check();
    // Page 1 is read, so page 2 (2:1–5) is next and counts on reaching 2:6.
    await page.getByRole("button", { name: "+1 halaman" }).click();
    await page.goto("/surah/2/?ayat=5");
    await page.getByRole("button", { name: "Scroll" }).click();
    await expect(page.getByText("5 / 286", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Putar audio ayat 5" }).click();
    if (repeating) await startMurajaah(page, 5, 6, "2×");

    for (const ayah of repeating ? [6, 5, 6] : [6]) {
      await finishAyah(page);
      await expect(page.getByText(`${ayah} / 286`, { exact: true })).toBeVisible();
    }

    await page.goto("/khatam/");
    await expect(page.getByText(`${repeating ? 1 : 2} dari 604 halaman`)).toBeVisible();
  });
}
