import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const SCHEDULE = "quran-review-schedule";
const ACTIVITY = "quran-review-activity";
const LAST_VIEWED = { surahNumber: 18, ayahNumber: 5, timestamp: 1 };

type Seed = { bookmarks: string[]; notes?: object; tags?: object; schedule?: string };

/** Saved once, so a reload keeps whatever the page changed since. */
async function open(
  page: Page,
  { bookmarks, notes = {}, tags = {}, schedule }: Seed,
  path = "/bookmarks/",
) {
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
  await page.goto(path);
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
  await expect(panel(page)).not.toContainText("Sinkron jadwal:");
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
  expect(Object.keys(entries["1:1"]).sort()).toEqual(["due", "reviewed", "step", "updatedAt"]);
  expect(Number.isSafeInteger(entries["1:1"].updatedAt)).toBe(true);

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

const activity = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), ACTIVITY);
const week = (page: Page) =>
  panel(page).getByRole("list", { name: "7 hari terakhir" }).getByRole("listitem");

/** Rated on the two days before 31 December; only the first ayah is due then. */
const RECENT = JSON.stringify({
  version: 1,
  entries: {
    "1:1": { step: 1, due: "2026-12-31", reviewed: "2026-12-30" },
    "1:2": { step: 1, due: "2027-01-05", reviewed: "2026-12-29" },
  },
});

test("a streak ending yesterday holds today, and a rating extends it", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 31, 12, 0));
  // An existing reader: the schedule remembers the days, there is no log yet.
  await open(page, { bookmarks: ["1:1", "1:2"], schedule: RECENT });
  await expect(panel(page)).toContainText("Beruntun 2 hari");
  await expect(panel(page)).toContainText("di perangkat ini");
  await expect(week(page)).toHaveCount(7);
  await expect(week(page).nth(3)).toContainText("Senin, 28 Desember: belum Murajaah");
  await expect(week(page).nth(4)).toContainText("Selasa, 29 Desember: sudah Murajaah");
  await expect(week(page).nth(5)).toContainText("Rabu, 30 Desember: sudah Murajaah");
  await expect(week(page).nth(6)).toContainText("Hari ini, Kamis, 31 Desember: belum Murajaah");
  // Done is a tick, not only a colour.
  await expect(week(page).nth(5)).toContainText("✓");
  await expect(week(page).nth(6)).not.toContainText("✓");

  // Looking at the answer is not reviewing it.
  await reveal(page).click();
  expect(await activity(page)).toBeNull();
  await rating(page, "Lancar").click();
  await expect(panel(page)).toContainText("Beruntun 3 hari");
  await expect(week(page).nth(6)).toContainText("31 Desember: sudah Murajaah");
  // The rating overwrote the schedule's 30 December; the log kept it.
  expect(await activity(page)).toEqual(["2026-12-29", "2026-12-30", "2026-12-31"]);

  await page.reload();
  await expect(panel(page)).toContainText("Beruntun 3 hari");
});

test("removing an ayah keeps its days in the streak", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 31, 12, 0));
  await open(page, { bookmarks: ["1:1", "1:2"], schedule: RECENT });
  await page.getByRole("button", { name: "Keluarkan dari jadwal Al-Faatiha ayat 1" }).click();
  await expect(panel(page)).toContainText("0 hari ini · 1 dijadwalkan");
  await expect(panel(page)).toContainText("Beruntun 2 hari");
});

test("the home card keeps yesterday's streak past midnight", async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 31, 23, 59) });
  await open(page, { bookmarks: ["1:1"] });
  await page.getByRole("button", { name: "Jadwalkan semua (1)" }).click();
  await expect(panel(page)).toContainText("Beruntun 0 hari");
  expect(await activity(page)).toBeNull();
  await reveal(page).click();
  await rating(page, "Lancar").click();
  await expect(panel(page)).toContainText("Beruntun 1 hari");

  await page.goto("/");
  await expect(widget(page)).toContainText("Beruntun 1 hari");
  await expect(widget(page)).toContainText("di perangkat ini");
  const dots = widget(page).getByRole("img");
  await expect(dots).toHaveAccessibleName("Murajaah 1 dari 7 hari terakhir, hari ini sudah");
  await page.clock.fastForward("02:00");
  await expect(dots).toHaveAccessibleName("Murajaah 1 dari 7 hari terakhir, hari ini belum");
  await expect(widget(page)).toContainText("Beruntun 1 hari");
});

test("a corrupt or unsavable activity log never blocks a rating", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.addInitScript((key) => {
    const setItem = Storage.prototype.setItem;
    setItem.call(localStorage, key, "{not json");
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("full", "QuotaExceededError");
      setItem.call(this, name, value);
    };
  }, ACTIVITY);
  await open(page, { bookmarks: ["1:1"] });
  await page.getByRole("button", { name: "Jadwalkan semua (1)" }).click();
  await reveal(page).click();
  await rating(page, "Lancar").click();
  await expect(panel(page)).toContainText("Selesai untuk hari ini.");
  await expect(panel(page)).toContainText("Beruntun 1 hari");
  expect((await saved(page))["1:1"].step).toBe(1);
  expect(errors).toEqual([]);
});

const widget = (page: Page) => page.getByRole("link", { name: /Murajaah Hari Ini/ });
const listReady = (page: Page) => expect(page.getByRole("tab", { name: "Surah" })).toBeVisible();

/** Entries as [ayah key, due day]; anything due later was reviewed on 30 December. */
const scheduleOf = (...items: [string, string][]) =>
  JSON.stringify({
    version: 1,
    entries: Object.fromEntries(items.map(([key, due]) => [key, { step: 1, due, reviewed: null }])),
  });

test("home shows no card until a bookmarked ayah is scheduled", async ({ page }) => {
  await open(page, { bookmarks: ["1:1"], schedule: scheduleOf(["2:5", "2020-01-01"]) }, "/");
  await listReady(page);
  // The resume card proves the saved state has loaded.
  await expect(page.getByRole("link", { name: /^Lanjutkan membaca/ })).toBeVisible();
  await expect(widget(page)).toHaveCount(0);
  await expect(page.locator(".review-slot")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-review");
});

test("home counts due ayat and leaves the reading state alone", async ({ page }) => {
  await open(
    page,
    {
      bookmarks: ["1:1", "1:2", "1:3"],
      schedule: scheduleOf(["1:1", "2020-01-01"], ["1:2", "2020-01-01"], ["1:3", "2999-01-01"]),
    },
    "/",
  );
  await expect(widget(page)).toContainText("2 ayat menunggu");
  const before = await reading(page);
  const entries = await saved(page);

  await widget(page).focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toContainText("2 hari ini · 3 dijadwalkan");
  expect(await reading(page)).toEqual(before);
  expect(await saved(page)).toEqual(entries);
});

test("home says today is done, then refills at midnight", async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 11, 31, 23, 59) });
  await open(page, { bookmarks: ["1:1"], schedule: scheduleOf(["1:1", "2027-01-01"]) }, "/");
  await expect(widget(page)).toContainText("Selesai hari ini");
  await expect(widget(page)).toContainText("Berikutnya 1 Januari");

  // No focus or visibility event: the page is simply left open.
  await page.clock.fastForward("02:00");
  await expect(widget(page)).toContainText("1 ayat menunggu");
});

test("home follows another tab, and a return on a later day", async ({ page, context }) => {
  await page.clock.install({ time: new Date(2026, 11, 31, 12, 0) });
  await open(page, { bookmarks: ["1:1"] }, "/");
  await listReady(page);
  await expect(widget(page)).toHaveCount(0);

  const other = await context.newPage();
  await other.clock.install({ time: new Date(2026, 11, 31, 12, 0) });
  await other.goto("/bookmarks/");
  await other.getByRole("button", { name: "Jadwalkan semua (1)" }).click();
  await expect(widget(page)).toContainText("1 ayat menunggu");

  await reveal(other).click();
  await rating(other, "Ulangi").click();
  await expect(widget(page)).toContainText("Selesai hari ini");

  await page.clock.setSystemTime(new Date(2027, 0, 1, 6, 0));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(widget(page)).toContainText("1 ayat menunggu");
});

for (const width of [320, 390, 768, 1280, 1440]) {
  test(`home card fits and does not shift the page at ${width}px`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 29, 12, 0));
    await page.setViewportSize({ width, height: 700 });
    const bookmarks = Array.from({ length: 286 }, (_, index) => `2:${index + 1}`);
    // The longest streak the log can hold, up to the pinned 29 December.
    const log = JSON.stringify(
      Array.from({ length: 400 }, (_, index) =>
        new Date(Date.UTC(2026, 11, 29 - index)).toISOString().slice(0, 10),
      ),
    );
    const card = async (due: string, text: string) => {
      await page.evaluate(
        (entries) => entries.forEach(([key, value]) => localStorage.setItem(key!, value!)),
        [
          [SCHEDULE, scheduleOf(...bookmarks.map((key): [string, string] => [key, due]))],
          [ACTIVITY, log],
        ],
      );
      const listTop = async () => (await page.getByRole("tab", { name: "Surah" }).boundingBox())!.y;
      // The page as first painted: prerendered markup and the head script only.
      await page.route("**/*.js", (route) => route.abort());
      await page.reload();
      await expect(widget(page)).toHaveCount(0);
      const firstPaint = await listTop();
      await page.unroute("**/*.js");
      await page.reload();
      await expect(widget(page)).toContainText(text);
      // The card landed in the space that was held for it.
      expect(await listTop()).toBe(firstPaint);
      const box = (await widget(page).boundingBox())!;
      expect(box.height).toBe(120);
      await expect(widget(page)).toContainText("Beruntun 400 hari");
      // Nothing inside spills out of the card.
      expect(
        await widget(page).evaluate((card) => {
          const outer = card.getBoundingClientRect();
          return [...card.querySelectorAll("span")].filter((element) => {
            const inner = element.getBoundingClientRect();
            return inner.left < outer.left || inner.right > outer.right;
          }).length;
        }),
      ).toBe(0);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      // Clear of the prayer card above and the list below.
      const above = (await page.getByRole("link", { name: /Jadwal Sholat/ }).boundingBox())!;
      const below = (await page.getByRole("tab", { name: "Surah" }).boundingBox())!;
      expect(above.y + above.height).toBeLessThanOrEqual(box.y);
      expect(box.y + box.height).toBeLessThanOrEqual(below.y);
    };

    await open(page, { bookmarks }, "/");
    await card("2020-01-01", "286 ayat menunggu");
    // September is the longest month name.
    await card("2027-09-30", "Berikutnya 30 September");
  });
}
