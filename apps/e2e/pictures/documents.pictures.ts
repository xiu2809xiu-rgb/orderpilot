import type { Page } from "@playwright/test";
import {
  attachToOrder,
  demoPaper,
  expect,
  putInCabinet,
  sendDocument,
  signInAs,
  storeNewDraft,
  storeOrderToStart,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// The Documents page (#230): a person's own uploads by their numbers, a search
// that finds one, a search that only comes close, one by a part number, and the
// filters. Then what the page says to somebody who has none.

const searchOf = (page: Page) =>
  page.getByRole("searchbox", { name: "Search", exact: true });

const rowsOf = (page: Page) => page.locator("main tbody tr");

/** Eight papers of a new sign-in, in each state that a paper of the demo folder can rest in. */
async function fillCabinet(page: Page): Promise<void> {
  await signInAs(page, "SUPPORT", { fresh: true });
  const put = async (
    paper: string,
    name: string,
    type?: Parameters<typeof putInCabinet>[2],
  ) => putInCabinet(page, await demoPaper(`${paper}.pdf`, name), type);

  await put("invoice-so-0001", "invoice galvera.pdf", "SALES_INVOICE");
  await put("pl-so-0026", "packing list 0026.pdf", "PACKING_LIST");
  await put("vendor-pi-po-0061", "quenby proforma.pdf", "PROFORMA_INVOICE");
  // One that a person has confirmed, field by field.
  await storeOrderToStart(page);
  const proforma = await put(
    "pi-so-0051",
    "dambera proforma.pdf",
    "PROFORMA_INVOICE",
  );
  const { orderNo } = await storeNewDraft();
  await attachToOrder(page, orderNo, proforma);
  // One whose type nobody has decided, and a scan that is not read.
  await put("pi-so-0063", "scan0042.pdf");
  await sendDocument(
    page,
    await demoPaper(
      "po-letter-so-0120-scanned.pdf",
      "20261218_scan_of_a_purchase_order_from_the_front_desk.pdf",
    ),
  );
  await put("po-boxed-so-0102", "vellamar po.pdf");
}

async function openDocuments(page: Page): Promise<void> {
  await page.goto("/documents");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

const SIZES = [
  { size: "1440", use: { viewport: { width: 1440, height: 1100 } } },
  { size: "1366", use: { viewport: { width: 1366, height: 768 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 1100 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test("what a person has uploaded, and the searches", async ({
      page,
      picture,
    }) => {
      test.setTimeout(240_000);
      await fillCabinet(page);
      await openDocuments(page);
      await expect(rowsOf(page)).toHaveCount(8);
      await picture(`documents-list-${size}`);

      const search = async (words: string, rows: number, name: string) => {
        await searchOf(page).fill(words);
        // Until this search was asked, the rows of the last one are shown.
        await expect(
          page.getByText(`Search: ${words}`, { exact: true }),
        ).toBeVisible();
        await untilQuiet(page);
        await expect(rowsOf(page)).toHaveCount(rows);
        await searchOf(page).blur();
        await picture(`documents-${name}-${size}`);
      };
      await search("PO-IN-4807", 1, "found");
      await search("90zz0065", 1, "part");
      await search("PO-IN-4808", 1, "close");
      await expect(page.getByText(/^No exact match/)).toBeVisible();
      await page.getByRole("button", { name: "More", exact: true }).click();
      await expect(page.getByRole("menuitem", { name: "Print" })).toBeVisible();
      await untilQuiet(page);
      await picture(`documents-close-more-${size}`);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await searchOf(page).fill("nothing like this");
      await expect(page.getByText("No results match")).toBeVisible();
      await untilQuiet(page);
      await picture(`documents-none-${size}`);

      await searchOf(page).fill("");
      await expect(rowsOf(page)).toHaveCount(8);
      const fold = page.getByRole("button", { name: /^Filters/ });
      if (await fold.isVisible()) await fold.click();
      await page.getByRole("button", { name: /^More filters/ }).click();
      const more = page.getByRole("dialog");
      await more.getByRole("combobox", { name: "Company" }).click();
      await expect(page.getByRole("option").first()).toBeVisible();
      await untilQuiet(page);
      await picture(`documents-company-${size}`);
      await page
        .getByRole("option", { name: "Galvera Office Systems (Pvt) Ltd" })
        .click();
      await expect(rowsOf(page)).toHaveCount(1);
      await untilQuiet(page);
      await picture(`documents-filters-${size}`);
      await page.keyboard.press("Escape");
      await expect(more).toHaveCount(0);
      await picture(`documents-filtered-${size}`);
    });

    test("nothing uploaded yet", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT", { fresh: true });
      await openDocuments(page);
      await expect(page.getByText("No documents yet")).toBeVisible();
      await picture(`documents-empty-${size}`);
    });
  });
}

test.describe("for other roles", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a role that does not upload", async ({ page, picture }) => {
    await signInAs(page, "FINANCE");
    await openDocuments(page);
    await expect(page.getByText("No documents yet")).toBeVisible();
    await picture("documents-empty-no-upload-1440");
  });

  test("a role that may not read documents", async ({ page, picture }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await openDocuments(page);
    await picture("documents-denied-1440");
  });
});
