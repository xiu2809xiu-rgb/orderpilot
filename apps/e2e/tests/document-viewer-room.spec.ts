import type { Locator, Page } from "@playwright/test";
import {
  chooseField,
  demoPaper,
  expect,
  expectPageAt,
  holdBack,
  isWhole,
  longOrder,
  openLongOrder,
  openRead,
  orderOfThreeShapes,
  pageOf,
  paperIn,
  paperSight,
  putInCabinet,
  READ_PAGES,
  sightAtRest,
  signInAs,
  smallPage,
  test,
  untilQuiet,
  vendorInvoice,
  viewerOf,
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

/** What a frame that scrolls leaves of the app's page on a laptop, in px (the row of its controls and 3.75rem in pdf.css). */
const AROUND_THE_FRAME = 92;

/** What of it is under the frame, in px, with the row of the controls at the top of the screen. */
const UNDER_THE_FRAME = 16;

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
      // Into the margin of the app's page they would go without a scroll bar.
      pastTheRoom: columns.scrollWidth - columns.clientWidth,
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

/** Goes down the screen until this has come up whole from its foot. */
const downTo = (part: Locator) =>
  part.evaluate((element) => {
    element.scrollIntoView({ block: "end" });
  });

/** How the page in the frame overflows it, and the room that its scroll bar takes, in px. */
const frameOf = (viewer: Locator) =>
  paperIn(viewer).evaluate((frame) => ({
    sideways: frame.scrollWidth - frame.clientWidth,
    down: frame.scrollHeight - frame.clientHeight,
    bar: Math.round(frame.getBoundingClientRect().width) - frame.clientWidth,
  }));

/** Waits until what somebody chose is on the screen. */
const inSight = (page: Page) =>
  expect
    .poll(async () => (await paperSight(page)).chosen, {
      message: "what was chosen is on the screen",
    })
    .toBe(true);

/** Whether any of the paper's frame is on the screen. */
const showsThePaper = (page: Page) =>
  page.evaluate(() => {
    const [main, frame] = ["#main", '[data-slot="page-frame"]'].map(
      (selector) => document.querySelector(selector)?.getBoundingClientRect(),
    );
    if (!main || !frame) throw new Error("No page is open.");
    return frame.bottom > main.top && frame.top < main.bottom;
  });

/** Gives the window another size, and waits until the page stands in it, drawn. */
async function resize(
  page: Page,
  size: { width: number; height: number },
  zoom: number,
): Promise<void> {
  await page.setViewportSize(size);
  await expect
    .poll(() => page.evaluate(() => window.innerWidth))
    .toBe(size.width);
  await expectPageAt(page, zoom);
}

for (const viewport of [
  { width: 1536, height: 730 },
  { width: 1366, height: 657 },
]) {
  test.describe(`on a laptop of ${String(viewport.width)} by ${String(viewport.height)}`, () => {
    test.use({ viewport });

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

      await test.step("and stays there in a narrower window, where the fields stand under the paper", async () => {
        for (const width of [1100, viewport.width]) {
          await resize(page, { ...viewport, width }, 1);
          expect((await sightAtRest(page)).chosen, String(width)).toBe(true);
        }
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
          await resize(page, { width, height: 900 }, 1);
          await untilQuiet(page);
          await toTheTop(viewer);
          const at = `${menu} at ${String(width)}`;
          const now = await arrangement(page);
          expect(now, at).toMatchObject({
            fieldsBeside: now.room >= ROOM_FOR_BOTH,
            smallBeside: now.viewer >= ROOM_FOR_SMALL,
            pastTheRoom: 0,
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

    test("an enlarged page beside its fields stands on the screen whole, under a row of controls as tall as the hand needs", async ({
      page,
    }) => {
      const viewer = await openLongOrder(page);
      await viewer.getByRole("button", { name: "Zoom in" }).click();
      await expectPageAt(page, 1.5);
      await toTheTop(viewer);
      const sight = await sightAtRest(page);
      expect((await arrangement(page)).fieldsBeside).toBe(true);
      expect((await frameOf(viewer)).down).toBeGreaterThan(0);
      expect(sight.within.bottom).toBeCloseTo(UNDER_THE_FRAME, 0);
      expect(isWhole(sight)).toBe(true);
    });
  });
}

const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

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
  { place: "under the page, on a phone", use: PHONE },
]) {
  test.describe(place, () => {
    test.use(use);

    test("an enlarged page begins at its top after one of another shape, as far to the side as before", async ({
      page,
    }) => {
      const viewer = await openRead(page, orderOfThreeShapes());
      for (const zoom of [1.5, 2]) {
        await viewer.getByRole("button", { name: "Zoom in" }).click();
        await expectPageAt(page, zoom);
      }
      const { moved } = await sightAtRest(page);
      expect(Math.min(moved.left, moved.top)).toBeGreaterThan(0);
      for (const no of [2, 1]) {
        await smallPage(viewer, no).click();
        await expect(pageOf(viewer, no, 3)).toBeVisible();
        await expectPageAt(page, 2);
        const now = await sightAtRest(page);
        expect(now.moved.top).toBe(0);
        expect(now.moved.left).toBeGreaterThan(0);
      }
    });

    test("the page's room and the small pages stay as they are when an upright page follows a lying one", async ({
      page,
    }) => {
      const viewer = await openRead(page, orderOfThreeShapes());
      // From further down a lying page would be off the screen, which brings it back then.
      await downTo(smallPage(viewer, 2));
      const all = [
        // The room that the page stands in: what is under it stays too, and a longer row of small pages.
        viewer.locator(".dx-paper-place"),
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

test.describe("with the small pages under the page", () => {
  test.use(PHONE);

  /** Goes to the page as long as a till roll, and down it to the small pages. */
  async function downTheLongOne(page: Page, viewer: Locator): Promise<void> {
    await smallPage(viewer, 3).tap();
    await expect(pageOf(viewer, 3, 3)).toBeVisible();
    await expectPageAt(page, 1);
    await downTo(smallPage(viewer, 3));
    await sightAtRest(page);
    expect(await showsThePaper(page)).toBe(true);
  }

  test("the page after one as long as a till roll is on the screen, for a finger and for a key", async ({
    page,
  }) => {
    const viewer = await openRead(page, orderOfThreeShapes());

    await test.step("a finger gets all of it", async () => {
      await downTheLongOne(page, viewer);
      await smallPage(viewer, 1).tap();
      await expect(pageOf(viewer, 1, 3)).toBeVisible();
      await expectPageAt(page, 1);
      expect(isWhole(await sightAtRest(page))).toBe(true);
    });

    await test.step("a key gets the small page that has the focus, and as much of the page as there is room for", async () => {
      await downTheLongOne(page, viewer);
      await smallPage(viewer, 3).focus();
      await page.keyboard.press("Home");
      await expect(pageOf(viewer, 1, 3)).toBeVisible();
      await expectPageAt(page, 1);
      await sightAtRest(page);
      await expect(smallPage(viewer, 1)).toBeFocused();
      await expect(smallPage(viewer, 1)).toBeInViewport({ ratio: 1 });
      expect(await showsThePaper(page)).toBe(true);
    });
  });

  /** Opens a long order whose answer at this end of its address is held back. Gives what lets it come. */
  async function openWithout(
    page: Page,
    part: "pages" | "file",
    answer?: Parameters<typeof holdBack>[2],
  ) {
    await signInAs(page, "SUPPORT", { fresh: true });
    const id = await putInCabinet(page, longOrder(READ_PAGES));
    const letGo = await holdBack(
      page,
      `**/api/v1/documents/${id}/${part}`,
      answer,
    );
    await page.goto(`/upload?document=${id}`);
    return { viewer: viewerOf(page), letGo };
  }

  test("what stands under the paper stays where it is when the pages come", async ({
    page,
  }) => {
    const { viewer, letGo } = await openWithout(page, "pages");
    const fields = page.getByRole("group", { name: "Fields found" });
    await expect(fields).toBeVisible();
    await expect(viewer.getByLabel("Drawing page 1")).toBeVisible();
    await untilQuiet(page, {
      but: (request) => request.url().endsWith("/pages"),
    });
    const topOf = async () => (await placeOf(fields))[1] ?? 0;
    const kept = await topOf();
    letGo();
    await expectPageAt(page, 1);
    await expect(viewer.getByRole("radio")).toHaveCount(READ_PAGES);
    // An A4 page of a whole number of points is not quite the shape that was kept for it.
    expect(Math.abs((await topOf()) - kept)).toBeLessThanOrEqual(1);
  });

  test("the small pages stay where they are when the page cannot be drawn", async ({
    page,
  }) => {
    const { viewer, letGo } = await openWithout(page, "file", (route) =>
      route.fulfill({
        contentType: "application/pdf",
        body: "These words are no PDF.",
      }),
    );
    const small = viewer.getByRole("radiogroup");
    await expect(small).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Fields found" }),
    ).toBeVisible();
    await untilQuiet(page, {
      but: (request) => request.url().endsWith("/file"),
    });
    const kept = await placeOf(small);
    letGo();
    await expect(
      viewer.getByText("This page could not be drawn"),
    ).toBeVisible();
    await expect(viewer.getByRole("group", { name: "Zoom" })).toHaveCount(0);
    expect(await placeOf(small)).toEqual(kept);
  });

  test("a screen of another size leaves somebody in the list where they are, though they chose a field on the page before", async ({
    page,
  }) => {
    await openRead(
      page,
      await demoPaper("po-letter-so-0119.pdf", "order by letter.pdf"),
    );
    await chooseField(page, /^Total/);
    await inSight(page);
    await page.locator("#main").evaluate((main) => {
      main.scrollTop = main.scrollHeight;
    });
    const { moved } = await sightAtRest(page);
    expect(await showsThePaper(page)).toBe(false);

    // As when a notice comes at the foot of the screen.
    await resize(page, { width: 390, height: 700 }, 1);
    expect((await sightAtRest(page)).moved.screen).toBe(moved.screen);
    for (const size of [
      { width: 844, height: 390 },
      { width: 390, height: 844 },
    ]) {
      await resize(page, size, 1);
      await sightAtRest(page);
      expect(await showsThePaper(page), String(size.width)).toBe(false);
    }
  });
});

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

/** Whether the screen shows a place on the page, given as shares of its width and height. */
const isShown = (page: Page, place: { across: number; down: number }) =>
  page.evaluate(({ across, down }) => {
    const [main, frame, sheet] = [
      "#main",
      '[data-slot="page-frame"]',
      '[data-slot="page-sheet"]',
    ].map((selector) =>
      document.querySelector(selector)?.getBoundingClientRect(),
    );
    if (!main || !frame || !sheet) throw new Error("No page is open.");
    const x = sheet.left + across * sheet.width;
    const y = sheet.top + down * sheet.height;
    return (
      x >= frame.left &&
      x <= frame.right &&
      y >= Math.max(main.top, frame.top) &&
      y <= Math.min(main.bottom, frame.bottom)
    );
  }, place);

/** Opens the second page of a long order, with the viewer at the top of the screen. */
async function openTheSecond(page: Page): Promise<Locator> {
  const viewer = await openLongOrder(page);
  await smallPage(viewer, 2).tap();
  await expect(pageOf(viewer, 2, READ_PAGES)).toBeVisible();
  await expectPageAt(page, 1);
  await toTheTop(viewer);
  return viewer;
}

/** Opens it at 200 %, a third across and more than half down. */
async function lookCloser(page: Page): Promise<Locator> {
  const viewer = await openTheSecond(page);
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
  return viewer;
}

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
      const viewer = await lookCloser(page);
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
        expect(now.across).toBeCloseTo(looked.across, 2);
        expect(now.down).toBeCloseTo(looked.down, 2);
        expect(await small.evaluate((button) => button.isConnected)).toBe(true);
        await expect(smallPage(viewer, 2)).toBeFocused();
      }

      await test.step("and the top of a page that they only just turned to, as far to the side", async () => {
        await smallPage(viewer, 3).tap();
        await expect(pageOf(viewer, 3, READ_PAGES)).toBeVisible();
        for (const size of [lying, upright]) {
          await resize(page, size, 2);
          const { moved } = await sightAtRest(page);
          expect(moved.top, String(size.width)).toBe(0);
          expect(moved.left, String(size.width)).toBeGreaterThan(0);
        }
      });
    });

    for (const { zoom, open } of [
      { zoom: 1, open: openTheSecond },
      { zoom: 2, open: lookCloser },
    ]) {
      test(`turned, it goes to the place that somebody looked at, where the paper's top had left the screen, at ${String(100 * zoom)} %`, async ({
        page,
      }) => {
        const viewer = await open(page);
        const { height } = await paperIn(viewer).evaluate((frame) =>
          frame.getBoundingClientRect(),
        );
        await page.locator("#main").evaluate((main, by) => {
          main.scrollTop += by;
        }, 0.6 * height);
        expect((await sightAtRest(page)).within.top).toBeLessThan(0);
        const looked = await middleOf(page);
        for (const size of [lying, upright]) {
          await resize(page, size, zoom);
          await sightAtRest(page);
          expect(await isShown(page, looked), String(size.width)).toBe(true);
        }
      });
    }

    test("turned, it keeps the field that somebody chose on a whole page in sight", async ({
      page,
    }) => {
      await openRead(
        page,
        await demoPaper("po-letter-so-0119.pdf", "order by letter.pdf"),
      );
      await chooseField(page, /^Total/);
      await inSight(page);
      for (const size of [lying, upright, lying]) {
        await resize(page, size, 1);
        expect((await sightAtRest(page)).chosen, String(size.width)).toBe(true);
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
