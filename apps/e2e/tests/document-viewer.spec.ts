import type { Locator, Page } from "@playwright/test";
import {
  checkPage,
  expect,
  expectPageAt,
  longOrder,
  paperSight,
  putInCabinet,
  signInAs,
  test,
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

/** As many as the AI reads the fields of. No demo paper has more than two. */
const PAGES = 6;

/** What a finger needs, in px. */
const FINGER = 44;

/** The room that a page on a laptop leaves over and under the frame (`10rem` in pdf.css). */
const AROUND_THE_FRAME = 160;

const viewerOf = (page: Page) =>
  page.getByRole("region", { name: /^The pages of / });

const boxesOf = (viewer: Locator) =>
  viewer.getByRole("group", { name: "Fields on this page" });

/** Reads a long order of a new sign-in, and opens it. */
async function openLongOrder(page: Page): Promise<Locator> {
  await signInAs(page, "SUPPORT", { fresh: true });
  const id = await putInCabinet(page, longOrder(PAGES));
  await page.goto(`/upload?document=${id}`);
  const viewer = viewerOf(page);
  await expect(boxesOf(viewer)).toBeVisible();
  await expectPageAt(page, 1);
  return viewer;
}

/** The names of what Tab reaches in the viewer, from the control that has the focus to the last one. */
async function tabStops(page: Page): Promise<string[]> {
  const names: string[] = [];
  const inViewer = () =>
    page.evaluate(() => {
      const viewer = document.querySelector('[data-slot="page-frame"]');
      return (
        viewer?.closest("section")?.contains(document.activeElement) === true
      );
    });
  while (await inViewer()) {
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
      const stops = await tabStops(page);
      expect(stops.slice(0, 6)).toEqual([
        "Previous page",
        "Next page",
        "Zoom out",
        "Zoom 100%",
        "Zoom in",
        "Page 1",
      ]);
      const boxes = await boxesOf(viewer).getByRole("button").count();
      expect(boxes).toBeGreaterThan(0);
      expect(stops).toHaveLength(6 + boxes);
      await page.keyboard.press("Shift+Tab");
      await expect(viewer.locator(":focus")).toHaveCount(1);
    });

    await test.step("+ makes it larger, step by step, inside its frame", async () => {
      await zoomIn.focus();
      const before = await paperSight(page);
      for (const zoom of [1.5, 2, 3, 4]) {
        await page.keyboard.press("+");
        await expectPageAt(page, zoom);
        const now = await paperSight(page);
        expect(now).toMatchObject({ focus: "Zoom in", past: 0 });
        expect(now.moved.screen).toBe(before.moved.screen);
        expect(now.tall * LAPTOP.viewport.height).toBeLessThanOrEqual(
          LAPTOP.viewport.height - AROUND_THE_FRAME + 1,
        );
      }
      await page.keyboard.press("+");
      expect((await paperSight(page)).zoom).toBe(4);
    });

    await test.step("the arrows, Home and End turn it, still as large, from its top", async () => {
      await viewer.getByRole("radio", { name: "Page 1" }).focus();
      for (const [key, now] of [
        ["ArrowDown", 2],
        ["End", PAGES],
        ["ArrowDown", PAGES],
        ["Home", 1],
      ] as const) {
        await page.keyboard.press(key);
        await expect(
          viewer.getByText(`Page ${String(now)} of ${String(PAGES)}`),
        ).toBeVisible();
        await expectPageAt(page, 4);
        const sight = await paperSight(page);
        expect(sight.focus).toBe(`Page ${String(now)}`);
        expect(sight.moved.top).toBe(0);
      }
    });

    await test.step("the frame is a stop of its own while it scrolls, and the arrows move the page in it", async () => {
      await page.keyboard.press("Tab");
      const before = await paperSight(page);
      expect(before.focus).toBe("Page 1, enlarged");
      await page.keyboard.press("ArrowDown");
      await expect
        .poll(async () => (await paperSight(page)).moved.top)
        .toBeGreaterThan(0);
      expect((await paperSight(page)).moved.screen).toBe(before.moved.screen);
    });

    await test.step("0 brings the whole page back, and the focus is not lost", async () => {
      await page.keyboard.press("0");
      await expectPageAt(page, 1);
      expect((await paperSight(page)).focus).toBe("page-frame");
      await page.keyboard.press("Tab");
      await expect(viewer.locator(":focus")).toHaveCount(1);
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

  test("the field that a person chooses stands in the frame, and stays there while the page grows", async ({
    page,
  }) => {
    const viewer = await openLongOrder(page);
    const zoomIn = viewer.getByRole("button", { name: "Zoom in" });
    await zoomIn.click();
    await zoomIn.click();
    await expectPageAt(page, 2);

    // At the foot of the page, out of the frame as it stands now.
    const total = page
      .getByRole("group", { name: "Fields found" })
      .getByRole("button", { name: /^Total/ });
    await total.click();
    await expect.poll(async () => (await paperSight(page)).chosen).toBe(true);
    expect((await paperSight(page)).past).toBe(0);

    for (const [button, zoom] of [
      ["Zoom in", 3],
      ["Zoom in", 4],
      ["Zoom out", 3],
    ] as const) {
      await viewer.getByRole("button", { name: button }).click();
      await expectPageAt(page, zoom);
      expect(await paperSight(page)).toMatchObject({ chosen: true, past: 0 });
    }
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

  /** Moves a finger over the screen, from the middle of what is given. It lets go without a swing. */
  async function drag(
    page: Page,
    from: Locator,
    { x = 0, y = 0 }: { x?: number; y?: number },
  ): Promise<void> {
    const at = await middleOnScreen(from);
    const screen = await page.context().newCDPSession(page);
    await screen.send("Input.synthesizeScrollGesture", {
      ...at,
      xDistance: x,
      yDistance: y,
      gestureSourceType: "touch",
    });
  }

  /** The middle of the part of an element that is on the screen. */
  function middleOnScreen(of: Locator): Promise<{ x: number; y: number }> {
    return of.evaluate((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return {
        x: (Math.max(left, 0) + Math.min(right, window.innerWidth)) / 2,
        y: (Math.max(top, 0) + Math.min(bottom, window.innerHeight)) / 2,
      };
    });
  }

  test("a finger enlarges a page, moves it in its frame and turns it, and the screen never moves sideways", async ({
    page,
  }) => {
    const viewer = await openLongOrder(page);
    const paper = viewer.locator('[data-slot="page-frame"]');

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
        ...Array.from({ length: PAGES }, (_, at) => `Page ${String(at + 1)}`),
      ]);
      expect(sizes.filter(({ least }) => least < FINGER)).toEqual([]);
    });

    await test.step("a finger on the whole page moves the screen, as it does anywhere", async () => {
      await paper.scrollIntoViewIfNeeded();
      const before = await paperSight(page);
      expect(before.past).toBe(0);
      await drag(page, paper, { y: -200 });
      const after = await paperSight(page);
      expect(after.moved.screen).toBeGreaterThan(before.moved.screen + 100);
      expect(after.moved).toMatchObject({ left: 0, top: 0 });
    });

    await test.step("enlarged, the page moves in its frame and the screen stays", async () => {
      const zoomIn = viewer.getByRole("button", { name: "Zoom in" });
      await zoomIn.tap();
      await zoomIn.tap();
      await expectPageAt(page, 2);
      const before = await paperSight(page);
      expect(before.past).toBe(0);
      expect(before.tall).toBeLessThanOrEqual(0.7);

      await drag(page, paper, { x: -100 });
      const aside = await paperSight(page);
      expect(aside.moved.left).toBeGreaterThan(before.moved.left + 50);
      expect(aside).toMatchObject({
        past: 0,
        moved: { screen: before.moved.screen },
      });

      await drag(page, paper, { y: 100 });
      const up = await paperSight(page);
      expect(up.moved.top).toBeLessThan(aside.moved.top - 50);
      expect(up.moved.screen).toBe(before.moved.screen);
    });

    await test.step("at the end of the frame the finger moves the screen on", async () => {
      await paper.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      const before = await paperSight(page);
      await drag(page, paper, { y: -200 });
      const after = await paperSight(page);
      expect(after.moved.screen).toBeGreaterThan(before.moved.screen + 100);
      expect(after.moved.top).toBe(before.moved.top);
    });

    await test.step("a small page under the page turns to it, still as large", async () => {
      await viewer.getByRole("radio", { name: "Page 3" }).tap();
      await expect(
        viewer.getByText(`Page 3 of ${String(PAGES)}`),
      ).toBeVisible();
      await expectPageAt(page, 2);
      expect((await paperSight(page)).moved.top).toBe(0);
    });

    await test.step("at its largest it holds no more pixels than one canvas may", async () => {
      const zoomIn = viewer.getByRole("button", { name: "Zoom in" });
      await zoomIn.tap();
      await zoomIn.tap();
      await expectPageAt(page, 4);
      const sight = await paperSight(page);
      expect(sight.past).toBe(0);
      expect(sight.pixels).toBeLessThan(17_000_000);
    });

    await test.step("two fingers enlarge the whole screen, which stays the browser's own", async () => {
      const screen = await page.context().newCDPSession(page);
      await screen.send("Input.synthesizePinchGesture", {
        ...(await middleOnScreen(paper)),
        scaleFactor: 2,
        gestureSourceType: "touch",
      });
      expect(
        await page.evaluate(() => window.visualViewport?.scale),
      ).toBeGreaterThan(1.5);
      expect((await paperSight(page)).zoom).toBe(4);
    });
  });
});
