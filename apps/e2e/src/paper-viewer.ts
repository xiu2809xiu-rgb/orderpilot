import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page } from "@playwright/test";
import { putInCabinet, sendDocument } from "./cabinet.js";
import { A4, madePdf, type PdfLine } from "./made-pdf.js";
import { expectPageAt, paperSight, type PaperSight } from "./paper-sight.js";
import { signInAs } from "./session.js";
import { longOrder, type FileToSend } from "./stored-documents.js";

// The viewer of a paper (P-93, #231, ADR 0132), as a test finds it on a page,
// and the papers that no demo file is: with many pages, with pages of several
// shapes, and with what matters near the foot of a page.

/** As many pages as the AI reads the fields of. No demo paper has more than two. */
export const READ_PAGES = 6;

/** As many as the server keeps. Nobody reads its fields, so its page is as wide as its card, and taller than a window. */
export const MOST_PAGES = 20;

export const viewerOf = (page: Page): Locator =>
  page.getByRole("region", { name: /^The pages of / });

/** The boxes of the fields that were found on the page. */
export const boxesIn = (viewer: Locator): Locator =>
  viewer.getByRole("group", { name: "Fields on this page" });

/** The frame that the page stands in. */
export const paperIn = (viewer: Locator): Locator =>
  viewer.locator('[data-slot="page-frame"]');

export const smallPage = (viewer: Locator, no: number): Locator =>
  viewer.getByRole("radio", { name: `Page ${String(no)}`, exact: true });

/** The words that say which page is on the screen. */
export const pageOf = (viewer: Locator, no: number, all: number): Locator =>
  viewer.getByText(`Page ${String(no)} of ${String(all)}`);

/** Chooses a field in the list beside the page, by the words that its button begins with. */
export const chooseField = (page: Page, name: RegExp): Promise<void> =>
  page
    .getByRole("group", { name: "Fields found" })
    .getByRole("button", { name })
    .click();

/** Opens a paper of a new sign-in once its fields have been read. Of a type other than a customer's PO, the person has said which it is. */
export async function openRead(
  page: Page,
  file: FileToSend,
  type?: Parameters<typeof putInCabinet>[2],
): Promise<Locator> {
  await signInAs(page, "SUPPORT", { fresh: true });
  const id = await putInCabinet(page, file, type);
  await page.goto(`/upload?document=${id}`);
  const viewer = viewerOf(page);
  await expect(boxesIn(viewer)).toBeVisible();
  await expectPageAt(page, 1);
  return viewer;
}

export const openLongOrder = (page: Page): Promise<Locator> =>
  openRead(page, longOrder(READ_PAGES));

/** Sends the longest paper that the server keeps, and opens it once it has been read. */
export async function openTallPaper(page: Page): Promise<Locator> {
  await signInAs(page, "SUPPORT", { fresh: true });
  const id = await sendDocument(page, longOrder(MOST_PAGES));
  await page.goto(`/upload?document=${id}`);
  const viewer = viewerOf(page);
  await expect(pageOf(viewer, 1, MOST_PAGES)).toBeVisible({ timeout: 45_000 });
  await expectPageAt(page, 1);
  return viewer;
}

/**
 * What the viewer shows once the page in its frame and the app's own page have
 * stood still for ten frames in a row. Ask for what should have moved first: a
 * scroll that has not begun stands still as well.
 */
export async function sightAtRest(page: Page): Promise<PaperSight> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const frame = document.querySelector('[data-slot="page-frame"]');
        const main = document.querySelector("#main");
        if (!frame || !main) {
          reject(new Error("No page is open."));
          return;
        }
        let last = "";
        let still = 0;
        const look = () => {
          const now = [
            frame.scrollLeft,
            frame.scrollTop,
            main.scrollTop,
          ].join();
          still = now === last ? still + 1 : 0;
          last = now;
          if (still === 10) resolve();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
  return paperSight(page);
}

/** A label and its value, as a form prints them. */
const pair = (label: string, value: string): PdfLine => [
  { x: 56, words: label },
  { x: 190, words: value },
];

/**
 * A vendor's proforma invoice to Spectra that prints where the money goes near
 * the foot of its page, far below its fields. The bank and the numbers are made
 * up, as those of the demo papers are.
 */
export const vendorInvoice = (): FileToSend => ({
  name: "proforma invoice of a vendor.pdf",
  mimeType: "application/pdf",
  buffer: madePdf([
    [
      "PROFORMA INVOICE",
      "Quenby Origin Works",
      "Synthetic demo data",
      "",
      pair("PI Number:", `PI-${randomUUID().slice(0, 8)}`),
      pair("PO Number:", "PO-0061"),
      pair("Bill To:", "Spectra Demo Pte Ltd"),
      pair("Currency:", "USD"),
      "",
      [
        { x: 56, words: "Part Number" },
        { x: 190, words: "Description" },
        { x: 340, words: "Quantity" },
        { x: 420, words: "Unit Price" },
        { x: 500, words: "Amount" },
      ],
      [
        { x: 56, words: "SYN-KB-1" },
        { x: 190, words: "Synthetic keyboard" },
        { x: 340, words: "10" },
        { x: 420, words: "5.00" },
        { x: 500, words: "50.00" },
      ],
      [
        { x: 420, words: "Total:" },
        { x: 500, words: "50.00" },
      ],
      ...Array.from({ length: 18 }, () => ""),
      "Payment details",
      pair("Beneficiary:", "Quenby Origin Works"),
      pair("Bank:", "Demo Bank (not a real bank)"),
      pair("Account number:", "0000 0000 0003"),
      pair("SWIFT code:", "DEMOZZ00"),
    ],
  ]),
});

/** An order on an upright sheet, with its terms on a lying one and on one that is as long as a till roll. */
export const orderOfThreeShapes = (): FileToSend =>
  longOrder(3, [
    A4,
    { width: A4.height, height: A4.width },
    { width: A4.width, height: 3000 },
  ]);
