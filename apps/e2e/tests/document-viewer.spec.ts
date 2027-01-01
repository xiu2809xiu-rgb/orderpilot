import type { Locator, Page } from "@playwright/test";
import {
  checkPage,
  chooseField,
  expect,
  expectPageAt,
  isWhole,
  longOrder,
  MOST_PAGES,
  MOST_PIXELS,
  moveFingers,
  openLongOrder,
  openTallPaper,
  pageOf,
  paperIn,
  paperSight,
  putInCabinet,
  READ_PAGES,
  sightAtRest,
  signInAs,
  smallPage,
  test,
  viewerOf,
  type PaperSight,
} from "../src/index.js";
import { flatPng } from "../src/flat-png.js";

// P-93 (#231, ADR 0132): a person looks closer at a paper of their own. They
// make its page larger and turn it, with the keys alone or with a finger, and
// nothing outside the page's frame moves with it. The browser of the unit tests
// has no sizes, no scrolling and no canvas, so what hangs on them is asked here.

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
};

/** What a finger needs, in px. */
const FINGER = 44;

/** What a frame leaves of the app's page on a laptop at the least, in px (`5.75rem` in pdf.css). */
const AROUND_THE_FRAME = 92;

/** Scrolls the app's page until the foot of the paper stands at the foot of the window. */
async function toTheFoot(page: Page, viewer: Locator): Promise<void> {
  await paperIn(viewer).evaluate((element) => {
    element.scrollIntoView({ block: "end" });
  });
  expect((await paperSight(page)).within.top).toBeLessThan(0);
}

/** How far under the foot of the frame the words about its page begin, in px. */
const roomUnder = (viewer: Locator): Promise<number> =>
  viewer
    .getByRole("region", { name: "What the outlines mean" })
    .evaluate((words) => {
      const frame = document.querySelector('[data-slot="page-frame"]');
      if (!frame) throw new Error("No page is open.");
      return (
        words.getBoundingClientRect().top - frame.getBoundingClientRect().bottom
      );
    });

/** The names of what Tab reaches in the viewer, from the control that has the focus until Tab leaves it. */
async function tabStops(page: Page, viewer: Locator): Promise<string[]> {
  const names: string[] = [];
  while ((await viewer.locator(":focus").count()) > 0) {
    names.push((await paperSight(page)).focus);
    if (names.length > 60) throw new Error("Tab never leaves the viewer.");
    await page.keyboard.press("Tab");
  }
  return names;
}

test.describe("on a laptop", () => {
  test.use(LAPTOP);

  test("the keys alone make a page larger, move it and turn it, and the focus stays where it was", async ({
    page,
  }) => {
    const viewer = await openLongOrder(page);
    const zoomIn = viewer.getByRole("button", { name: "Zoom in" });

    await test.step("Tab reaches every control once, the small pages as one, and goes on", async () => {
      await viewer.getByRole("button", { name: "Previous page" }).focus();
      // The boxes on the page are no stops: the list beside it is their way (ADR 0079).
      expect(await tabStops(page, viewer)).toEqual([
        "Previous page",
        "Next page",
        "Zoom out",
        "Zoom 100%",
        "Zoom in",
        "Page 1",
      ]);
      await page.keyboard.press("Shift+Tab");
      await expect(smallPage(viewer, 1)).toBeFocused();
    });

    await test.step("with Ctrl, Alt or Command held, a key on the small pages is the browser's", async () => {
      for (const key of ["Control+End", "Alt+ArrowRight", "Meta+ArrowDown"]) {
        await page.keyboard.press(key);
      }
      await page.keyboard.press("ArrowDown");
      // One of them would have gone further than to the second.
      await expect(smallPage(viewer, 2)).toBeFocused();
      await expect(pageOf(viewer, 2, READ_PAGES)).toBeVisible();
      await page.keyboard.press("Home");
      await expect(pageOf(viewer, 1, READ_PAGES)).toBeVisible();
      await expectPageAt(page, 1);
    });

    await test.step("+ makes it larger, step by step, inside its frame", async () => {
      // Ctrl and End took the app's page to its foot, where the frame goes out
      // under the bar and + would bring it back. In the middle all of it is in sight.
      await page.locator("#main").evaluate((main) => {
        main.scrollTop = (main.scrollHeight - main.clientHeight) / 2;
      });
      await zoomIn.focus();
      const before = await sightAtRest(page);
      expect(isWhole(before)).toBe(true);
      expect(before.spare).toBeGreaterThan(AROUND_THE_FRAME);
      for (const zoom of [1.5, 2, 3, 4]) {
        await page.keyboard.press("+");
        await expectPageAt(page, zoom);
        const now = await paperSight(page);
        expect(now).toMatchObject({ focus: "Zoom in", past: 0 });
        expect(now.moved.screen).toBe(before.moved.screen);
        // The frame is as it was: only the page in it has grown.
        expect(now.spare).toBe(before.spare);
      }
      await page.keyboard.press("+");
      expect((await paperSight(page)).zoom).toBe(4);
    });

    await test.step("the arrows, Home and End turn it, still as large, from its top", async () => {
      await smallPage(viewer, 1).focus();
      for (const [key, now] of [
        ["ArrowDown", 2],
        ["End", READ_PAGES],
        ["ArrowDown", READ_PAGES],
        ["Home", 1],
      ] as const) {
        await page.keyboard.press(key);
        await expect(pageOf(viewer, now, READ_PAGES)).toBeVisible();
        await expectPageAt(page, 4);
        const sight = await paperSight(page);
        expect(sight.focus).toBe(`Page ${String(now)}`);
        expect(sight.moved.top).toBe(0);
      }
    });

    await test.step("the frame is a stop of its own while it scrolls, and the arrows move the page in it", async () => {
      await page.keyboard.press("Tab");
      await expect(paperIn(viewer)).toBeFocused();
      const before = await paperSight(page);
      expect(before.focus).toBe("Page 1");
      await page.keyboard.press("ArrowDown");
      await expect
        .poll(async () => (await paperSight(page)).moved.top)
        .toBeGreaterThan(0);
      expect((await paperSight(page)).moved.screen).toBe(before.moved.screen);
    });

    await test.step("0 brings the whole page back, and the focus is not lost", async () => {
      await page.keyboard.press("0");
      await expectPageAt(page, 1);
      await expect(paperIn(viewer)).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(smallPage(viewer, 1)).toBeFocused();
    });

    await test.step("outside the viewer the same keys only type", async () => {
      await page.getByRole("button", { name: "Edit PO number" }).click();
      const value = page.getByRole("textbox", { name: "Value of PO number" });
      await value.fill("");
      await page.keyboard.type("PO+0-1");
      await expect(value).toHaveValue("PO+0-1");
      expect((await paperSight(page)).zoom).toBe(1);
    });
  });

  for (const { who, reducedMotion } of [
    { who: "somebody who asked for less motion", reducedMotion: "reduce" },
    { who: "everybody else", reducedMotion: "no-preference" },
  ] as const) {
    test.describe(`for ${who}`, () => {
      test.use({ reducedMotion });

      test("the field that a person chooses stands in the frame, and stays in sight while the page grows", async ({
        page,
      }) => {
        const viewer = await openLongOrder(page);
        const zoomIn = viewer.getByRole("button", { name: "Zoom in" });
        const choose = async (field: RegExp) => {
          await chooseField(page, field);
          await expect
            .poll(async () => (await paperSight(page)).chosen)
            .toBe(true);
        };

        await test.step("a field at the foot of the page, out of the frame as it stood", async () => {
          await zoomIn.click();
          await zoomIn.click();
          await expectPageAt(page, 2);
          await choose(/^Total/);
          for (const [button, zoom] of [
            ["Zoom in", 3],
            ["Zoom in", 4],
            ["Zoom out", 3],
          ] as const) {
            await viewer.getByRole("button", { name: button }).click();
            await expectPageAt(page, zoom);
            expect(await paperSight(page)).toMatchObject({
              chosen: true,
              past: 0,
            });
          }
        });

        await test.step("a field on the first screen, where the window cuts the frame off", async () => {
          await viewer
            .getByRole("button", { name: "Zoom 300%, back to 100%" })
            .click();
          await expectPageAt(page, 1);
          await choose(/^PO number/);
          await page.locator("#main").evaluate((main) => {
            main.scrollTop = 0;
          });
          const before = await sightAtRest(page);
          expect(before.chosen).toBe(true);
          expect(before.within.bottom).toBeLessThan(0);
          for (const zoom of [1.5, 2, 3, 4]) {
            await zoomIn.click();
            await expectPageAt(page, zoom);
            const now = await paperSight(page);
            expect(now).toMatchObject({ chosen: true, past: 0 });
            expect(now.moved.screen).toBe(before.moved.screen);
          }
        });
      });
    });
  }

  test("beside a page taller than the window, the small pages and the focus stay on the screen", async ({
    page,
  }) => {
    const viewer = await openTallPaper(page);

    await test.step("the words about the page stand right under it, however many small ones there are", async () => {
      expect(await roomUnder(viewer)).toBeLessThan(40);
    });

    await test.step("wherever the keys turn to, and only what comes into view is drawn small", async () => {
      await smallPage(viewer, 1).focus();
      for (const [key, now] of [
        ["ArrowDown", 2],
        ["ArrowDown", 3],
        ["ArrowDown", 4],
        ["ArrowDown", 5],
        ["ArrowDown", 6],
        ["End", MOST_PAGES],
        ["Home", 1],
      ] as const) {
        const { drawn } = (await paperSight(page)).small;
        if (now === MOST_PAGES) expect(drawn).not.toContain(MOST_PAGES);
        await page.keyboard.press(key);
        await expect(pageOf(viewer, now, MOST_PAGES)).toBeVisible();
        await expect(smallPage(viewer, now)).toBeFocused();
        await expect(smallPage(viewer, now)).toBeInViewport({ ratio: 1 });
        expect((await paperSight(page)).within.top).toBeGreaterThanOrEqual(0);
        await expect
          .poll(async () => (await paperSight(page)).small.waiting)
          .toEqual([]);
      }
      expect((await paperSight(page)).small.drawn).toContain(MOST_PAGES);
    });

    await test.step("far down the page they are still there, and the one pressed starts at its top", async () => {
      await toTheFoot(page, viewer);
      await expect(smallPage(viewer, 4)).toBeInViewport({ ratio: 1 });
      await smallPage(viewer, 4).click();
      await expect(pageOf(viewer, 4, MOST_PAGES)).toBeVisible();
      await expectPageAt(page, 1);
      expect((await paperSight(page)).within.top).toBeGreaterThanOrEqual(0);
    });

    await test.step("far down the page, one that a key makes larger is back on the screen, whole", async () => {
      await toTheFoot(page, viewer);
      await page.keyboard.press("+");
      await expectPageAt(page, 1.5);
      const sight = await paperSight(page);
      expect(sight.focus).toBe("Page 4");
      expect(isWhole(sight)).toBe(true);
    });

    await test.step("so is one whose top only the app's bar hides", async () => {
      await paperIn(viewer).evaluate((frame) => {
        const main = document.querySelector("#main");
        if (!main) throw new Error("The app is not on the screen.");
        const { top } = main.getBoundingClientRect();
        // The window still has the top of the frame: it stands under the bar.
        main.scrollTop += frame.getBoundingClientRect().top - top / 2;
      });
      expect(isWhole(await sightAtRest(page))).toBe(false);
      await page.keyboard.press("+");
      await expectPageAt(page, 2);
      expect(isWhole(await paperSight(page))).toBe(true);
    });

    await test.step("at its largest it holds no more pixels than one canvas may", async () => {
      await page.keyboard.press("+");
      await page.keyboard.press("+");
      await expectPageAt(page, 4);
      const { pixels } = await paperSight(page);
      expect(pixels.needed).toBeGreaterThan(MOST_PIXELS);
      expect(pixels.page).toBeLessThanOrEqual(MOST_PIXELS);
      expect(pixels.small).toBeLessThan(MOST_PIXELS / 20);
    });
  });

  test("the whole page again shows the totals at its foot that a person was reading", async ({
    page,
  }) => {
    const viewer = await openTallPaper(page);
    /** Whether the last words that the page prints, its total, are on the screen. */
    const seesTheTotal = () =>
      viewer
        .locator(".dx-pdf-outline")
        .last()
        .evaluate((words) => {
          const shown = document
            .querySelector("#main")
            ?.getBoundingClientRect();
          const at = words.getBoundingClientRect();
          return (
            shown !== undefined &&
            at.top >= shown.top &&
            at.bottom <= shown.bottom
          );
        });
    await viewer.getByRole("button", { name: "Zoom in" }).focus();
    await page.keyboard.press("+");
    await page.keyboard.press("+");
    await expectPageAt(page, 2);
    await paperIn(viewer).evaluate((frame) => {
      frame.scrollTop = frame.scrollHeight;
    });
    await sightAtRest(page);
    expect(await seesTheTotal()).toBe(true);
    await page.keyboard.press("0");
    await expectPageAt(page, 1);
    // It is taller than the screen, and does not scroll in its frame.
    expect((await paperSight(page)).spare).toBeLessThan(0);
    expect(await seesTheTotal()).toBe(true);
  });

  test("a page stands where its place was kept while it was on its way", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT", { fresh: true });
    const id = await putInCabinet(page, longOrder(READ_PAGES));
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    await page.route(`**/api/v1/documents/${id}/pages`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/upload?document=${id}`);
    const viewer = viewerOf(page);
    /** Where a part of the viewer stands in it, and its size, to a whole pixel. */
    const placeOf = (part: Locator) =>
      part.evaluate((element) => {
        const at = element.getBoundingClientRect();
        const all = element.closest("section")?.getBoundingClientRect();
        if (!all) throw new Error("This is no part of the viewer.");
        return [at.left - all.left, at.top - all.top, at.width, at.height].map(
          Math.round,
        );
      });
    const kept = await placeOf(
      viewer.getByRole("status", { name: "Drawing page 1" }),
    );
    letGo();
    await expectPageAt(page, 1);
    expect(await placeOf(paperIn(viewer))).toEqual(kept);
  });

  test("a photo is made larger in the same way", async ({ page }) => {
    await signInAs(page, "SUPPORT", { fresh: true });
    const id = await putInCabinet(page, longOrder(1));
    // The Mock AI reads no photo, so the answers about a PDF are told as those of a photo.
    await page.route(`**/api/v1/documents/${id}`, async (route) => {
      const answer = await route.fetch();
      const { data } = (await answer.json()) as { data: object };
      await route.fulfill({
        response: answer,
        json: { data: { ...data, name: "photo of an order.png" } },
      });
    });
    await page.route(`**/api/v1/documents/${id}/file`, (route) =>
      route.fulfill({
        contentType: "image/png",
        body: flatPng(1190, 1684, [214, 203, 180]),
      }),
    );
    await page.goto(`/upload?document=${id}`);
    const viewer = viewerOf(page);
    await expect(
      viewer.getByRole("img", { name: "Page 1 of photo of an order.png" }),
    ).toBeVisible();
    await expectPageAt(page, 1);
    // One page has no small ones to choose from.
    await expect(viewer.getByRole("radio")).toHaveCount(0);

    await viewer.getByRole("button", { name: "Zoom in" }).focus();
    await page.keyboard.press("+");
    await page.keyboard.press("+");
    await expectPageAt(page, 2);
    expect((await paperSight(page)).past).toBe(0);
    await page.keyboard.press("0");
    await expectPageAt(page, 1);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`in the ${colorScheme} theme`, () => {
      test.use({ colorScheme });

      test("the page has no fault by axe's rules, whole and enlarged", async ({
        page,
      }) => {
        const viewer = await openLongOrder(page);
        await checkPage(page);
        const zoomIn = viewer.getByRole("button", { name: "Zoom in" });
        await zoomIn.click();
        await zoomIn.click();
        await expectPageAt(page, 2);
        await checkPage(page);
      });
    });
  }
});

test.describe("on a phone", () => {
  test.use(PHONE);

  /** The middle of the part of an element that is on the screen, under the app's bar. */
  function middleOnScreen(of: Locator): Promise<{ x: number; y: number }> {
    return of.evaluate((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      const seen = document.querySelector("#main")?.getBoundingClientRect();
      if (!seen) throw new Error("The app is not on the screen.");
      return {
        x: (Math.max(left, seen.left) + Math.min(right, seen.right)) / 2,
        y: (Math.max(top, seen.top) + Math.min(bottom, seen.bottom)) / 2,
      };
    });
  }

  /** Where something went: on (towards its end), back, or nowhere. A finger's first few px move nothing. */
  function wayFrom(before: number, now: number): string {
    if (now === before) return "nowhere";
    if (Math.abs(now - before) < 50) return "hardly anywhere";
    return now > before ? "on" : "back";
  }

  /**
   * Moves a finger over a part of the viewer, from its middle, and waits until
   * what it should move has moved and everything stands still again. Only then
   * the page in its frame and the screen are looked at: what should have stayed
   * could have gone a moment later. The screen never goes sideways.
   */
  async function drag(
    page: Page,
    from: Locator,
    by: { x?: number; y?: number },
    goes: { left?: string; top?: string; screen?: string },
    hasMoved?: () => Promise<boolean>,
  ): Promise<void> {
    const before = await paperSight(page);
    const waysTo = ({ moved }: PaperSight) => ({
      left: wayFrom(before.moved.left, moved.left),
      top: wayFrom(before.moved.top, moved.top),
      screen: wayFrom(before.moved.screen, moved.screen),
    });
    await moveFingers(page, { from: await middleOnScreen(from), by });
    await expect
      .poll(async () => {
        if (hasMoved) return hasMoved();
        const ways = waysTo(await paperSight(page));
        return Object.values(ways).some((way) => way !== "nowhere");
      })
      .toBe(true);
    const after = await sightAtRest(page);
    expect({ ...waysTo(after), past: after.past }).toEqual({
      left: "nowhere",
      top: "nowhere",
      screen: "nowhere",
      past: 0,
      ...goes,
    });
  }

  test("a finger enlarges a page, moves it in its frame and turns it, and the screen never moves sideways", async ({
    page,
  }) => {
    const viewer = await openLongOrder(page);
    const paper = paperIn(viewer);

    await test.step("every control is as large as a finger needs", async () => {
      await expect(
        viewer.getByRole("button", { name: "Next page" }),
      ).toBeHidden();
      const sizes = await viewer.evaluate((element) =>
        [...element.querySelectorAll("button")]
          .filter((button) => !button.closest('[data-slot="page-sheet"]'))
          .map((button) => ({
            name: button.getAttribute("aria-label"),
            box: button.getBoundingClientRect(),
          }))
          .filter(({ box }) => box.width > 0)
          .map(({ name, box }) => ({
            name,
            least: Math.min(box.width, box.height),
          })),
      );
      expect(sizes.map(({ name }) => name)).toEqual([
        "Zoom out",
        "Zoom 100%",
        "Zoom in",
        ...Array.from(
          { length: READ_PAGES },
          (_, at) => `Page ${String(at + 1)}`,
        ),
      ]);
      expect(sizes.filter(({ least }) => least < FINGER)).toEqual([]);
    });

    await test.step("a finger on the whole page moves the screen, as it does anywhere", async () => {
      await paper.scrollIntoViewIfNeeded();
      await drag(page, paper, { y: -200 }, { screen: "on" });
    });

    await test.step("enlarged, the page moves in its frame and the screen stays", async () => {
      const zoomIn = viewer.getByRole("button", { name: "Zoom in" });
      await zoomIn.tap();
      await zoomIn.tap();
      await expectPageAt(page, 2);
      expect((await paperSight(page)).tall).toBeLessThanOrEqual(0.7);
      await drag(page, paper, { x: -100 }, { left: "on" });
      await drag(page, paper, { x: 100 }, { left: "back" });
      await drag(page, paper, { y: -100 }, { top: "on" });
      await drag(page, paper, { y: 100 }, { top: "back" });
    });

    await test.step("at the foot of the frame the same finger moves the screen on", async () => {
      await drag(page, paper, { y: -400 }, { top: "on" });
      await expect
        .poll(() =>
          paper.evaluate(
            ({ scrollHeight, scrollTop, clientHeight }) =>
              scrollHeight - scrollTop - clientHeight,
          ),
        )
        .toBeLessThanOrEqual(1);
      await drag(page, paper, { y: -200 }, { screen: "on" });
    });

    await test.step("a small page under the page turns to it, still as large, and the screen stays", async () => {
      await smallPage(viewer, 3).scrollIntoViewIfNeeded();
      const before = await paperSight(page);
      await smallPage(viewer, 3).tap();
      await expect(pageOf(viewer, 3, READ_PAGES)).toBeVisible();
      await expectPageAt(page, 2);
      expect((await paperSight(page)).moved).toMatchObject({
        top: 0,
        screen: before.moved.screen,
      });
    });

    await test.step("the row of the small pages moves under a finger, and the screen stays", async () => {
      const row = viewer.getByRole("radiogroup");
      const last = smallPage(viewer, READ_PAGES);
      await expect(last).not.toBeInViewport({ ratio: 1 });
      const along = () => row.evaluate((element) => element.scrollLeft);
      const before = await along();
      await drag(
        page,
        row,
        { x: -200 },
        {},
        async () => (await along()) > before,
      );
      await expect(last).toBeInViewport({ ratio: 1 });
      await expect
        .poll(async () => (await paperSight(page)).small.waiting)
        .toEqual([]);
    });

    await test.step("at its largest nothing lies past the screen's edge either", async () => {
      const zoomIn = viewer.getByRole("button", { name: "Zoom in" });
      await zoomIn.tap();
      await zoomIn.tap();
      await expectPageAt(page, 4);
      expect((await paperSight(page)).past).toBe(0);
    });

    await test.step("two fingers enlarge the whole screen, which stays the browser's own", async () => {
      const { x, y } = await middleOnScreen(paper);
      await moveFingers(
        page,
        { from: { x: x - 10, y }, by: { x: -90 } },
        { from: { x: x + 10, y }, by: { x: 90 } },
      );
      await expect
        .poll(() => page.evaluate(() => window.visualViewport?.scale))
        .toBeGreaterThan(1.5);
      expect((await paperSight(page)).zoom).toBe(4);
    });
  });
});
