import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const SCHEDULE = "quran-review-schedule";
const LAST_VIEWED = { surahNumber: 18, ayahNumber: 5, timestamp: 1 };

type Seed = { bookmarks: string[]; notes?: object; tags?: object; schedule?: string };

/** Saved once, so a reload keeps whatever the page changed since. */
async function open(page: Page, { bookmarks, notes = {}, tags = {}, schedule }: Seed) {
  await page.addInitScript(
    ([store, saved, key]) => {
      if (localStorage.getItem("quran-store") !== null) return;
      localStorage.setItem("quran-store", store!);
      if (saved !== null) localStorage.setItem(key!, saved);
    },
    [
      JSON.stringify({
        state: {
          bookmarks: bookmarks.map((item, index) => {
            const [surah, ayah] = item.split(":").map(Number);
            return { surah, ayah, createdAt: index + 1 };
          }),
          notes,
          tags,
          lastViewed: LAST_VIEWED,
          khatams: { "1": 7 },
          audioAutoAdvance: true,
        },
        version: 0,
      }),
      schedule ?? null,
      SCHEDULE,
    ],
  );
  await page.goto("/bookmarks/");
}

const panel = (page: Page) => page.getByRole("region", { name: "Murajaah Harian" });
const reveal = (page: Page) => panel(page).getByRole("button", { name: "Tampilkan Ayat" });
const rating = (page: Page, name: "Ulangi" | "Lancar" | "Hafal") =>
  panel(page).getByRole("button", { name: new RegExp(`^${name}`) });

const saved = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "null")?.entries ?? null,
    SCHEDULE,
  );

const reading = (page: Page) =>
  page.evaluate(() => {
    const { state } = JSON.parse(localStorage.getItem("quran-store")!);
    const { lastViewed, khatams, khatamPlan, audioAutoAdvance, readingLog } = state;
    return { lastViewed, khatams, khatamPlan, audioAutoAdvance, readingLog };
  });

test("enroll, recall, rate all three ways, and keep it after a reload", async ({ page }) => {
  await open(page, {
    bookmarks: ["1:1", "1:2", "1:3"],
    notes: { "1:1": { text: "pembuka", updatedAt: 1 } },
  });
  await expect(panel(page)).toContainText("0 hari ini · 0 dijadwalkan");
  const before = await reading(page);

  await page.getByRole("button", { name: "Jadwalkan Al-Faatiha ayat 1", exact: true }).click();
  await expect(panel(page)).toContainText("1 hari ini · 1 dijadwalkan");
  await page.getByRole("button", { name: "Jadwalkan semua (2)" }).click();
  await expect(panel(page)).toContainText("3 hari ini · 3 dijadwalkan");

  // The cue shows before the answer does.
  await expect(panel(page).getByRole("heading", { level: 3 })).toHaveText("Al-Faatiha · Ayat 1");
  await expect(panel(page)).toContainText("pembuka");
  await expect(panel(page).locator("[lang=ar]")).toHaveCount(0);
  await expect(rating(page, "Lancar")).toHaveCount(0);

  await reveal(page).press("Enter");
  await expect(panel(page).getByRole("group", { name: "Jawaban" })).toBeFocused();
  await expect(panel(page).locator("[lang=ar]")).toBeVisible();
  // Readable, not merely present: `text-base` alone is also the card's colour.
  const translation = panel(page).getByText("Dengan nama Allah");
  const card = await panel(page).evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(translation).not.toHaveCSS("color", card);
  await expect(rating(page, "Ulangi")).toContainText("1 hr");
  await expect(rating(page, "Lancar")).toContainText("3 hr");
  await expect(rating(page, "Hafal")).toContainText("7 hr");

  await rating(page, "Ulangi").press("Enter");
  await expect(reveal(page)).toBeFocused();
  await reveal(page).click();
  await rating(page, "Lancar").click();
  // A double click must not reveal or rate the card that follows.
  await reveal(page).click();
  await rating(page, "Hafal").dblclick();
  await expect(panel(page)).toContainText("Selesai untuk hari ini.");
  await expect(panel(page)).toContainText("0 hari ini · 3 dijadwalkan");

  const entries = await saved(page);
  expect([entries["1:1"].step, entries["1:2"].step, entries["1:3"].step]).toEqual([0, 1, 2]);
  expect(Object.keys(entries["1:1"]).sort()).toEqual(["due", "reviewed", "step"]);

  await page.reload();
  await expect(panel(page)).toContainText("0 hari ini · 3 dijadwalkan");
  expect(await saved(page)).toEqual(entries);
  expect(await reading(page)).toEqual(before);
});

test("enrolls by tag, and unscheduling can be undone", async ({ page }) => {
  await open(page, { bookmarks: ["1:1", "1:2", "1:3"], tags: { "1:2": ["hafalan"] } });
  await page.getByRole("button", { name: "hafalan (1)" }).click();
  await page.getByRole("button", { name: "Jadwalkan tag “hafalan” (1)" }).click();
  expect(Object.keys(await saved(page))).toEqual(["1:2"]);

  await page.getByRole("button", { name: "Keluarkan dari jadwal Al-Faatiha ayat 2" }).click();
  expect(await saved(page)).toEqual({});
  await page.getByRole("button", { name: "Urungkan" }).click();
  expect(Object.keys(await saved(page))).toEqual(["1:2"]);

  // Without its bookmark the ayah leaves the queue; with it, it comes back.
  await page.getByRole("button", { name: "Hapus bookmark Al-Faatiha ayat 2" }).click();
  await expect(panel(page)).toContainText("0 hari ini · 0 dijadwalkan");
  await page.getByRole("button", { name: "Urungkan" }).click();
  await expect(panel(page)).toContainText("1 hari ini · 1 dijadwalkan");
});

test("damaged storage keeps what is valid", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await open(page, {
    bookmarks: ["1:1", "1:2"],
    schedule: JSON.stringify({
      version: 1,
      entries: {
        "1:1": { step: 2, due: "2020-01-01", reviewed: null },
        "1:2": { step: 99, due: "soon" },
      },
    }),
  });
  await expect(panel(page)).toContainText("1 data jadwal rusak");
  await expect(panel(page)).toContainText("1 hari ini · 1 dijadwalkan");

  await page.evaluate((key) => localStorage.setItem(key, "{not json"), SCHEDULE);
  await page.reload();
  await expect(panel(page)).toContainText("tidak bisa dibaca");
  await page.getByRole("button", { name: "Jadwalkan semua (2)" }).click();
  await expect(panel(page)).toContainText("2 hari ini · 2 dijadwalkan");
  expect(errors).toEqual([]);
});

test("another tab's rating shows here, and a new day refills the queue", async ({
  page,
  context,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 31, 23, 0) });
  await open(page, { bookmarks: ["1:1"] });
  await page.getByRole("button", { name: "Jadwalkan semua (1)" }).click();
  await reveal(page).click();

  const other = await context.newPage();
  await other.clock.install({ time: new Date(2026, 11, 31, 23, 0) });
  await other.goto("/bookmarks/");
  await reveal(other).click();
  await rating(other, "Ulangi").click();
  await expect(panel(page)).toContainText("Selesai untuk hari ini.");

  await page.clock.setSystemTime(new Date(2027, 0, 1, 6, 0));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(panel(page)).toContainText("1 hari ini · 1 dijadwalkan");
});

test("card audio repeats the one ayah and obeys the Sleep Timer", async ({ page }) => {
  await page.addInitScript(() => {
    const created: EventTarget[] = [];
    class MockAudio extends EventTarget {
      constructor(public src: string) {
        super();
        created.push(this);
      }
      play() {
        return Promise.resolve();
      }
      pause() {}
    }
    Object.assign(window, { Audio: MockAudio, mockAudio: created });
  });
  await open(page, { bookmarks: ["1:2"] });
  const before = await reading(page);
  await page.getByRole("button", { name: "Jadwalkan semua (1)" }).click();
  await reveal(page).click();

  const bar = page.getByRole("region", { name: "Pemutar audio" });
  const finish = () =>
    page.evaluate(() => {
      (window as unknown as { mockAudio: EventTarget[] }).mockAudio
        .at(-1)
        ?.dispatchEvent(new Event("ended"));
    });
  const play = panel(page).getByRole("button", { name: "Putar audio · Murajaah 3×" });
  await play.click();
  await expect(bar).toContainText("Ayat 2 · 1/3");
  await finish();
  await expect(bar).toContainText("Ayat 2 · 2/3");

  await bar.getByRole("button", { name: /dan timer tidur/ }).click();
  await page.getByRole("dialog").getByText("Akhir ayat").click();
  await finish();
  await expect(bar).toBeHidden();

  // Rating while it plays stops the audio with the card.
  await play.click();
  await rating(page, "Lancar").click();
  await expect(bar).toBeHidden();
  expect(await reading(page)).toEqual(before);
});

for (const width of [320, 390, 768, 1280, 1440]) {
  test(`fits at ${width}px with the longest content`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 700 });
    const tag = "w".repeat(30);
    await open(page, {
      bookmarks: ["2:282", "2:283"],
      notes: { "2:282": { text: "panjang".repeat(285), updatedAt: 1 } },
      tags: { "2:282": [tag] },
    });
    /** Controls outside the viewport or over one another. */
    const problems = () =>
      page.evaluate(() => {
        const boxes = [...document.querySelectorAll("main button, main a, main input")].map(
          (el) => ({ name: el.textContent ?? "", box: el.getBoundingClientRect() }),
        );
        const found: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) found.push("page overflows");
        boxes.forEach(({ name, box }, index) => {
          if (box.left < 0 || box.right > window.innerWidth) found.push(`${name} outside`);
          for (const other of boxes.slice(index + 1)) {
            const x = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
            const y = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
            if (x > 0.5 && y > 0.5) found.push(`${name} overlaps ${other.name}`);
          }
        });
        return found;
      });
    await page.getByRole("button", { name: `${tag} (1)` }).click();
    await page.getByRole("button", { name: `Jadwalkan tag “${tag}” (1)` }).click();
    expect(await problems()).toEqual([]);
    await reveal(page).click();
    await expect(panel(page).locator("[lang=ar]")).toBeVisible();
    expect(await problems()).toEqual([]);
    await panel(page)
      .getByRole("button", { name: /^Putar audio/ })
      .click();
    await expect(page.getByRole("region", { name: "Pemutar audio" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    // The undo toast sits above the player bar, not over it.
    await page.getByRole("button", { name: "Semua (2)" }).click();
    await page.getByRole("button", { name: "Jadwalkan Al-Baqara ayat 283" }).click();
    await page.getByRole("button", { name: "Keluarkan dari jadwal Al-Baqara ayat 283" }).click();
    const bar = await page.getByRole("region", { name: "Pemutar audio" }).boundingBox();
    const toast = await page.getByRole("button", { name: "Urungkan" }).boundingBox();
    expect(toast!.y + toast!.height).toBeLessThanOrEqual(bar!.y);
  });
}
