import type { Locator, Page } from "@playwright/test";
import {
  chooseField,
  demoPaper,
  expect,
  expectPageAt,
  openLongOrder,
  openRead,
  orderOfThreeShapes,
  pageOf,
  paperIn,
  paperSight,
  sightAtRest,
  signInAs,
  smallPage,
  test,
  untilQuiet,
  vendorInvoice,
  type PaperSight,
} from "../src/index.js";

// P-93 (#231, ADR 0132): the viewer of a paper arranges itself by the room it
// has, which the side menu, a scroll bar and the strip of open records take
// from. Headless Chromium hides its scroll bars: this file shows them, as a
// laptop with a mouse does. A screen that stands in for a touch screen has none.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** From this room on, in px, the paper and its fields stand beside each other (54rem in pdf.css). */
const ROOM_FOR_BOTH = 864;

/** The least width that a page then has, in px (24rem). */
const READABLE = 384;

/** From this width of the viewer on, in px, the small pages stand beside the page (28.5rem in useRoom.ts, less a pixel for how a browser rounds). */
const ROOM_FOR_SMALL = 455;

/** What a frame that scrolls leaves of the app's page on a laptop, in px (5.75rem in pdf.css). */
const AROUND_THE_FRAME = 92;

const isWhole = ({ within }: PaperSight) =>
  Math.min(within.top, within.bottom) >= 0;

/** How the viewer and the fields stand, and what of its controls lies under something else. All of it is read at one moment. */
function arrangement(page: Page) {
  return page.evaluate(() => {
    const one = (selector: string, inside: ParentNode = document) => {
      const element = inside.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(`There is no ${selector} on the page.`);
      return element;
    };
    const frame = one('[data-slot="page-frame"]');
    const viewer = frame.closest("section");
    const fields = [...document.querySelectorAll("[role=group]")].find(
      (group) => group.getAttribute("aria-label") === "Fields found",
    );
    const columns = viewer?.parentElement?.parentElement;
    if (!viewer || !fields || !columns) throw new Error("No paper is open.");
    const paper = frame.getBoundingClientRect();
    const small = one('[data-page="1"]', viewer).getBoundingClientRect();
    /** Whether a finger or a pointer on any part of this meets it, and nothing else. */
    const isFree = (control: HTMLElement) => {
      const { left, right, top, bottom } = control.getBoundingClientRect();
      return [
        [(left + right) / 2, (top + bottom) / 2],
        [left + 3, (top + bottom) / 2],
        [right - 3, (top + bottom) / 2],
      ].every(([x = 0, y = 0]) =>
        control.contains(document.elementFromPoint(x, y)),
      );
    };
    const controls = [...viewer.querySelectorAll("button")].filter(
      (button) =>
        !button.closest('[data-slot="page-sheet"], [role=radiogroup]') &&
        button.getBoundingClientRect().width > 0,
    );
    return {
      room: columns.getBoundingClientRect().width,
      viewer: viewer.getBoundingClientRect().width,
      paper: paper.width,
      fieldsBeside: fields.getBoundingClientRect().left >= paper.right,
      smallBeside: small.right <= paper.left,
      controls: controls.length,
      covered: controls
        .filter((control) => !isFree(control))
        .map((control) => control.getAttribute("aria-label")),
    };
  });
}

/** Scrolls the app's page, not the paper, until the viewer's controls stand at the top of the screen. */
const toTheTop = (viewer: Locator) =>
  viewer.evaluate((element) => {
    element.scrollIntoView({ block: "start" });
  });

/** How the page in the frame overflows it, and the room that its scroll bar takes, in px. */
const frameOf = (viewer: Locator) =>
  paperIn(viewer).evaluate((frame) => ({
    sideways: frame.scrollWidth - frame.clientWidth,
    down: frame.scrollHeight - frame.clientHeight,
    bar: Math.round(frame.getBoundingClientRect().width) - frame.clientWidth,
  }));

for (const viewport of [
  { width: 1536, height: 730 },
  { width: 1366, height: 657 },
]) {
  test.describe(`on a laptop of ${String(viewport.width)} by ${String(viewport.height)}`, () => {
    test.use({ viewport });

    const inSight = (page: Page) =>
      expect
        .poll(async () => (await paperSight(page)).chosen, {
          message: "what was chosen is on the screen",
        })
        .toBe(true);

    test("a field comes into sight wherever it is printed, with the page at 100 %", async ({
      page,
    }) => {
      const viewer = await openRead(
        page,
        await demoPaper("po-letter-so-0119.pdf", "order by letter.pdf"),
      );
      // The last one stands near the foot of the page, under the two others.
      for (const field of [/^Customer/, /^Total/, /^Buyer contact/]) {
        await chooseField(page, field);
        await inSight(page);
      }

      await test.step("for the page is taller than the screen, and scrolls down in its frame and never sideways", async () => {
        const sight = await sightAtRest(page);
        expect(sight.spare).toBeCloseTo(AROUND_THE_FRAME, 0);
        expect(isWhole(sight)).toBe(true);
        expect(sight.past).toBe(0);
        const { sideways, down, bar } = await frameOf(viewer);
        expect(sideways).toBe(0);
        expect(down).toBeGreaterThan(100);
        expect(bar).toBeGreaterThan(0);
      });

      await test.step("so the frame is a stop of the Tab key, and the arrows move the page in it", async () => {
        await viewer.getByRole("button", { name: "Zoom in" }).focus();
        await page.keyboard.press("Tab");
        await expect(paperIn(viewer)).toBeFocused();
        const { moved } = await paperSight(page);
        await page.keyboard.press("Home");
        await expect
          .poll(async () => (await paperSight(page)).moved.top)
          .toBeLessThan(moved.top);
      });
    });

    test("a line of a payment box at the foot of its page comes into sight, with the page at 100 %", async ({
      page,
    }) => {
      const viewer = await openRead(page, vendorInvoice(), "PROFORMA_INVOICE");
      await page
        .getByRole("button", { name: "Show on page: account number" })
        .click();
      await expect(viewer.locator('[data-slot="line-box"]')).toHaveCount(1);
      await inSight(page);
      expect(isWhole(await sightAtRest(page))).toBe(true);
    });
  });
}

test.describe("on a laptop of 1440 by 900", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the line that somebody asked for last stays in sight while the page grows, and not the field of before", async ({
    page,
  }) => {
    const viewer = await openRead(page, vendorInvoice(), "PROFORMA_INVOICE");
    const chosen = viewer.locator('[data-selected="true"]');
    await chooseField(page, /^PI number/);
    await expect(chosen).toHaveRole("button");
    await page
      .getByRole("button", { name: "Show on page: account number" })
      .click();
    await expect(chosen).toHaveRole("img");
    for (const zoom of [1.5, 2, 3]) {
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await expectPageAt(page, zoom);
      expect((await paperSight(page)).chosen).toBe(true);
      await expect(chosen).toHaveRole("img");
    }
  });

  test("with the strip of open records over it, the whole frame still fits on the screen", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT", { fresh: true });
    for (const order of ["SO-0001", "SO-0002"]) {
      await page.goto(`/orders/${order}`);
      await expect(
        page.getByRole("heading", { level: 1, name: new RegExp(order) }),
      ).toBeVisible();
    }
    const viewer = await openLongOrder(page);
    await expect(
      page.getByRole("navigation", { name: "Open records" }),
    ).toBeVisible();
    await toTheTop(viewer);
    for (const zoom of [1, 1.5, 2]) {
      if (zoom !== 1) {
        await viewer.getByRole("button", { name: "Zoom in" }).click();
      }
      await expectPageAt(page, zoom);
      const sight = await paperSight(page);
      expect(sight.spare).toBeCloseTo(AROUND_THE_FRAME, 0);
      expect(isWhole(sight)).toBe(true);
    }
  });

  test("a page that the screen shows whole takes no stop of its own", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1200 });
    const viewer = await openLongOrder(page);
    expect((await frameOf(viewer)).down).toBe(0);
    await smallPage(viewer, 1).focus();
    await page.keyboard.press("Tab");
    expect(await viewer.locator(":focus").count()).toBe(0);
  });
});

for (const { hand, touch } of [
  { hand: "a mouse", touch: false },
  { hand: "a finger", touch: true },
]) {
  test.describe(`with ${hand}`, () => {
    test.use({
      viewport: { width: 1280, height: 900 },
      hasTouch: touch,
      isMobile: touch,
    });

    test("the paper and its fields stand beside each other where the page can be read there, and no control lies under another", async ({
      page,
    }) => {
      const viewer = await openLongOrder(page);
      const seen: string[] = [];
      for (const menu of ["open", "rail"] as const) {
        if (menu === "rail") {
          await page.setViewportSize({ width: 1280, height: 900 });
          await page
            .getByRole("button", { name: "Collapse the panel" })
            .click();
          // At the window's edge the pointer is over no button, whose hint would lie over the viewer.
          await page.mouse.move(0, 450);
        }
        for (const width of [1280, 1180, 1100, 1024, 820, 640]) {
          await page.setViewportSize({ width, height: 900 });
          await expect
            .poll(() => page.evaluate(() => window.innerWidth))
            .toBe(width);
          await untilQuiet(page);
          await expectPageAt(page, 1);
          await toTheTop(viewer);
          const at = `${menu} at ${String(width)}`;
          const now = await arrangement(page);
          expect(now, at).toMatchObject({
            fieldsBeside: now.room >= ROOM_FOR_BOTH,
            smallBeside: now.viewer >= ROOM_FOR_SMALL,
            covered: [],
          });
          expect(now.controls, at).toBeGreaterThanOrEqual(5);
          if (now.fieldsBeside) {
            expect(now.paper, at).toBeGreaterThanOrEqual(READABLE);
          }
          expect((await paperSight(page)).past, at).toBe(0);
          if (now.fieldsBeside) seen.push(at);
        }
      }
      // A desktop has them beside each other however wide its menu is, and a tablet held upright never.
      expect(seen).toContain("open at 1280");
      expect(seen).toContain("rail at 1280");
      expect(seen.filter((at) => /820|640/.test(at))).toEqual([]);
    });
  });
}

/** Where a part of the viewer stands on the screen, and its size, to a whole px. */
const placeOf = (part: Locator): Promise<number[]> =>
  part.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return [left, top, width, height].map(Math.round);
  });

for (const { place, use } of [
  {
    place: "beside the page",
    use: { viewport: { width: 1440, height: 900 } },
  },
  {
    place: "under the page, on a phone",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
]) {
  test.describe(place, () => {
    test.use(use);

    test("the small pages stay where they are when an upright page follows a lying one", async ({
      page,
    }) => {
      const viewer = await openRead(page, orderOfThreeShapes());
      await smallPage(viewer, 2).scrollIntoViewIfNeeded();
      const all = [
        viewer.getByRole("radiogroup"),
        smallPage(viewer, 1),
        smallPage(viewer, 2),
      ];
      const places = () => Promise.all(all.map(placeOf));
      const before = await places();
      const { moved } = await paperSight(page);
      for (const no of [2, 1, 2]) {
        await smallPage(viewer, no).click();
        await expect(pageOf(viewer, no, 3)).toBeVisible();
        await expectPageAt(page, 1);
        expect((await sightAtRest(page)).moved.screen).toBe(moved.screen);
        expect(await places()).toEqual(before);
      }
      // Of a page as long as a till roll the top is shown, as tall as two others.
      const [, , , tall = 0] = await placeOf(
        smallPage(viewer, 3).locator("canvas"),
      );
      expect(tall).toBeGreaterThan(0);
      expect(tall).toBeLessThanOrEqual(112);
    });
  });
}

/** The place on the page that stands in the middle of what is seen of its frame, as shares of its width and height. */
const middleOf = (page: Page) =>
  page.evaluate(() => {
    const [main, frame, sheet] = [
      "#main",
      '[data-slot="page-frame"]',
      '[data-slot="page-sheet"]',
    ].map((selector) =>
      document.querySelector(selector)?.getBoundingClientRect(),
    );
    if (!main || !frame || !sheet) throw new Error("No page is open.");
    const top = Math.max(main.top, frame.top);
    const bottom = Math.min(main.bottom, frame.bottom);
    return {
      across: (frame.left + frame.width / 2 - sheet.left) / sheet.width,
      down: ((top + bottom) / 2 - sheet.top) / sheet.height,
    };
  });

for (const { screen, upright, lying } of [
  {
    screen: "a tablet",
    upright: { width: 820, height: 1180 },
    lying: { width: 1180, height: 820 },
  },
  {
    screen: "a phone",
    upright: { width: 390, height: 844 },
    lying: { width: 844, height: 390 },
  },
]) {
  test.describe(screen, () => {
    test.use({ viewport: upright, hasTouch: true, isMobile: true });

    test("turned on its side and back, it shows the same place of an enlarged page, beside the same small pages", async ({
      page,
    }) => {
      const viewer = await openLongOrder(page);
      await smallPage(viewer, 2).tap();
      await expect(pageOf(viewer, 2, 6)).toBeVisible();
      await toTheTop(viewer);
      for (const zoom of [1.5, 2]) {
        await viewer.getByRole("button", { name: "Zoom in" }).tap();
        await expectPageAt(page, zoom);
      }
      await paperIn(viewer).evaluate((frame) => {
        frame.scrollTo({
          left: 0.3 * (frame.scrollWidth - frame.clientWidth),
          top: 0.6 * (frame.scrollHeight - frame.clientHeight),
        });
      });
      await sightAtRest(page);
      const looked = await middleOf(page);
      await smallPage(viewer, 2).focus();
      const small = await smallPage(viewer, 2).evaluateHandle(
        (button) => button,
      );
      const { drawn } = (await paperSight(page)).small;
      expect(drawn).toContain(2);

      for (const size of [lying, upright]) {
        await page.setViewportSize(size);
        await expect
          .poll(() => page.evaluate(() => window.innerWidth))
          .toBe(size.width);
        // Right away: what was drawn small is not drawn anew.
        expect((await paperSight(page)).small.drawn).toEqual(
          expect.arrayContaining([...drawn]),
        );
        await expectPageAt(page, 2);
        const sight = await sightAtRest(page);
        expect(sight.past).toBe(0);
        const now = await middleOf(page);
        expect(now.across).toBeCloseTo(looked.across, 1);
        expect(now.down).toBeCloseTo(looked.down, 1);
        expect(await small.evaluate((button) => button.isConnected)).toBe(true);
        await expect(smallPage(viewer, 2)).toBeFocused();
      }
    });
  });
}

test.describe("a phone on its side", () => {
  test.use({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });

  test("an enlarged page stands whole on the screen, and every control is free", async ({
    page,
  }) => {
    const viewer = await openLongOrder(page);
    await toTheTop(viewer);
    await viewer.getByRole("button", { name: "Zoom in" }).tap();
    await expectPageAt(page, 1.5);
    const sight = await paperSight(page);
    expect(isWhole(sight)).toBe(true);
    expect(sight.past).toBe(0);
    await toTheTop(viewer);
    const now = await arrangement(page);
    expect(now.covered).toEqual([]);
    expect(now.controls).toBeGreaterThanOrEqual(3);
  });
});
