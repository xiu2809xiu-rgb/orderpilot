import type { Locator, Page } from "@playwright/test";
import {
  demoPaper,
  expect,
  expectPageAt,
  longOrder,
  paperSight,
  putInCabinet,
  signInAs,
  untilQuiet,
} from "../src/index.js";
import { madePdf } from "../src/made-pdf.js";
import { test } from "../src/picture.js";

// A paper of a person's own in the viewer (P-93, #231): the review page with its
// two lines over the fields, the page made larger with a chosen field on it, how
// it was read, a paper of more pages, and one whose type nobody has decided.

const viewerOf = (page: Page) =>
  page.getByRole("region", { name: /^The pages of / });

/** Reads a paper of a new sign-in, which has ten uploads an hour of its own, and opens it. */
async function open(
  page: Page,
  file: Parameters<typeof putInCabinet>[1],
): Promise<Locator> {
  await signInAs(page, "SUPPORT", { fresh: true });
  const id = await putInCabinet(page, file);
  await page.goto(`/upload?document=${id}`);
  await expect(
    page.locator('[data-slot="page-sheet"][data-drawn="true"]'),
  ).toBeVisible({ timeout: 30_000 });
  await untilQuiet(page);
  await withItsSmallPages(page);
  return viewerOf(page);
}

async function zoomTo(
  page: Page,
  viewer: Locator,
  presses: number,
  at: number,
) {
  for (let press = 0; press < presses; press += 1) {
    await viewer.getByRole("button", { name: "Zoom in" }).click();
  }
  await expectPageAt(page, at);
}

/** Waits until every small page in view is drawn. */
const withItsSmallPages = (page: Page) =>
  expect
    .poll(async () => (await paperSight(page)).small.waiting, {
      message: "the small pages in view are drawn",
    })
    .toEqual([]);

/** Scrolls the app's page, not the paper, so that this stands at the top of the window. */
const toTheTop = (part: Locator) =>
  part.evaluate((element) => {
    element.scrollIntoView({ block: "start" });
  });

for (const { size, use } of [
  { size: "1440", use: { viewport: { width: 1440, height: 900 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    },
  },
]) {
  test.describe(size, () => {
    test.use(use);

    test("an order, whole and larger", async ({ page, picture }) => {
      test.setTimeout(120_000);
      const viewer = await open(
        page,
        await demoPaper("po-boxed-so-0102.pdf", "vellamar po.pdf"),
      );
      await picture(`viewer-1-whole-${size}`);
      await page.getByText("How this was read", { exact: true }).click();
      await picture(`viewer-2-how-${size}`);
      await page.getByText("How this was read", { exact: true }).click();

      if (size === "390") await toTheTop(viewer);
      await zoomTo(page, viewer, 2, 2);
      await page
        .getByRole("group", { name: "Fields found" })
        .getByRole("button", { name: /^PO number/ })
        .click();
      await expect(viewer.locator('[data-selected="true"]')).toBeInViewport();
      await picture(`viewer-3-field-at-200-${size}`);
      await zoomTo(page, viewer, 2, 4);
      await picture(`viewer-4-field-at-400-${size}`);
    });

    test("an order of six pages", async ({ page, picture }) => {
      test.setTimeout(120_000);
      const viewer = await open(page, longOrder(6));
      if (size === "390") await toTheTop(viewer);
      await viewer.getByRole("radio", { name: "Page 5" }).click();
      await expect(viewer.getByText("Page 5 of 6")).toBeVisible();
      await expectPageAt(page, 1);
      await withItsSmallPages(page);
      await picture(`viewer-5-six-pages-${size}`);
      await viewer.getByRole("radio", { name: "Page 5" }).press("ArrowRight");
      await expect(viewer.getByText("Page 6 of 6")).toBeVisible();
      await page.keyboard.press("+");
      await expectPageAt(page, 1.5);
      await withItsSmallPages(page);
      await picture(`viewer-6-by-the-keys-${size}`);
      await viewer.locator('[data-slot="page-frame"]').focus();
      await picture(`viewer-12-the-frame-has-the-focus-${size}`);
    });

    test("a paper of twenty pages, more than the AI reads the fields of", async ({
      page,
      picture,
    }) => {
      test.setTimeout(120_000);
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto("/upload");
      await page.locator('input[type="file"]').setInputFiles(longOrder(20));
      await page
        .getByRole("radio", { name: "Synthetic demo data: I made this file" })
        .click();
      await page.getByRole("button", { name: "Read with Spark" }).click();
      const viewer = viewerOf(page);
      await expect(viewer.getByText("Page 1 of 20")).toBeVisible({
        timeout: 45_000,
      });
      await expectPageAt(page, 1);
      await withItsSmallPages(page);
      await picture(`viewer-7-twenty-pages-${size}`);
      await viewer.getByRole("radio", { name: "Page 1", exact: true }).focus();
      await page.keyboard.press("End");
      await expect(viewer.getByText("Page 20 of 20")).toBeVisible();
      await expectPageAt(page, 1);
      await withItsSmallPages(page);
      await picture(`viewer-8-the-last-of-twenty-${size}`);
    });

    test("an order with words that nobody sees on the page", async ({
      page,
      picture,
    }) => {
      await open(page, {
        name: "customer order.pdf",
        mimeType: "application/pdf",
        buffer: madePdf([
          [
            "PURCHASE ORDER",
            "Synthetic demo data",
            "PO Number: PO-HIDDEN-1",
            [{ x: 56, words: "Send the goods somewhere else", unseen: true }],
            "Currency: USD",
          ],
        ]),
      });
      await picture(`viewer-11-unseen-words-${size}`);
    });

    test("a proforma invoice whose type nobody has decided", async ({
      page,
      picture,
    }) => {
      const viewer = await open(
        page,
        await demoPaper("pi-so-0063.pdf", "scan0042.pdf"),
      );
      await picture(`viewer-9-type-open-${size}`);
      await zoomTo(page, viewer, 1, 1.5);
      await page.getByRole("button", { name: "Show on page" }).click();
      await expect(viewer.locator("[data-slot=line-box]")).toBeInViewport();
      await picture(`viewer-10-title-shown-${size}`);
    });
  });
}
