import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import {
  attachToOrder,
  checkPage,
  demoPaper,
  expect,
  expectNoAxeFaults,
  expectRefused,
  packingListSheet,
  putInCabinet,
  sendDocument,
  signInAs,
  storeNewDraft,
  test,
  untilQuiet,
  wordsAreCut,
} from "../src/index.js";

// The Documents page lists a person's own uploads and only theirs (#524, ADR
// 0094), and finds one by what is on it (#230, ADR 0130). Every file is sent
// from a fresh sign-in, so it counts against that sign-in's own limit and never
// the stored Support session's 10 an hour that the other document specs share.

/** A document in the list. It goes by its number once it was read, and the name of its file stays the tooltip. */
const documentOf = (page: Page, file: string) =>
  page.getByTitle(file, { exact: true });

const NOTHING_FOUND = "Change or clear the search and filters to see more.";

const searchOf = (page: Page) =>
  page.getByRole("searchbox", { name: "Search", exact: true });

test("a Support visitor finds their own upload on the Documents page, opens its review page, and the next visitor does not see it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const name = `end to end documents ${randomUUID()}.pdf`;
  await signInAs(page, "SUPPORT", { fresh: true });
  const id = await putInCabinet(
    page,
    await demoPaper("po-boxed-so-0102.pdf", name),
  );

  await page.goto("/documents");
  const upload = documentOf(page, name);
  await expect(upload).toHaveText("PO-IN-4807");
  const row = page.getByRole("row").filter({ has: upload });
  await expect(row).toContainText("Customer PO");
  await expect(row).toContainText("Vellamar Network Stores");
  await expect(row.getByText("Needs review", { exact: true })).toBeVisible();
  await expect(row.getByText("Read by AI", { exact: true })).toBeVisible();
  await expect(row.getByText("USD 7,862.10", { exact: true })).toBeVisible();
  await checkPage(page);

  await upload.click();
  await expect(page).toHaveURL(`/upload?document=${id}`);

  // The next visitor of the same role has a sign-in of their own.
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/documents");
  await expect(page.getByText("No documents yet")).toBeVisible();
  await expect(upload).toHaveCount(0);
  await checkPage(page);
});

test("a document is found by its PO number, its company or a part number, and what only comes close is said to be that", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const order = documentOf(page, "scan 0115.pdf");
  const packed = documentOf(page, "packing list.csv");
  const close = page.getByText("No exact match. These come close.");
  /** Types a search, and expects one of the two papers and not the other. */
  const find = async (words: string, found: Locator, other: Locator) => {
    await searchOf(page).fill(words);
    await expect(other).toHaveCount(0);
    await expect(found).toBeVisible();
  };

  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/documents");
  await expect(page.getByText("No documents yet")).toBeVisible();

  await test.step("the open list fills by itself", async () => {
    await putInCabinet(
      page,
      await demoPaper("po-table-so-0115.pdf", "scan 0115.pdf"),
    );
    await putInCabinet(page, packingListSheet(), "PACKING_LIST");
    await expect(order).toHaveText("PO-BD-4898");
    await expect(packed).toHaveText(/^PL-/);
  });

  await test.step("by the number, the company or a part, as a person says them", async () => {
    await find("po 4898", order, packed);
    await find("4501", packed, order);
    await find("meghora", order, packed);
    await find("syn b2", packed, order);
    await expect(
      page.getByRole("row").filter({ has: packed }).getByText("Part SYN-B2"),
    ).toBeVisible();
    await expect(close).toHaveCount(0);
  });

  await test.step("a number with one digit wrong only comes close, and is not taken away as a match", async () => {
    await find("PO-BD-4899", order, packed);
    await expect(close).toBeVisible();
    await checkPage(page);
    await page.getByRole("button", { name: "More", exact: true }).click();
    const menu = page.getByRole("menu");
    await expect(
      menu.getByText("Only exact matches can be exported or printed."),
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "Export as CSV" }),
    ).toHaveAttribute("aria-disabled", "true");
    await expectNoAxeFaults(page, '[role="menu"]', undefined, {
      menuOpen: true,
    });
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });

  await test.step("a number that nothing resembles finds nothing", async () => {
    await searchOf(page).fill("XQ-77310055");
    await expect(page.getByText("No results match")).toBeVisible();
    await expect(order.or(packed)).toHaveCount(0);
    await expect(close).toHaveCount(0);
  });

  await test.step("by a company of those on the papers, under More filters", async () => {
    await searchOf(page).fill("");
    await expect(order.or(packed)).toHaveCount(2);
    await page.getByRole("button", { name: /^More filters/ }).click();
    const more = page.getByRole("dialog");
    await more.getByRole("combobox", { name: "Company" }).click();
    await page
      .getByRole("option", { name: "Meghora Distribution Ltd" })
      .click();
    await expect(packed).toHaveCount(0);
    await expect(order).toBeVisible();
    await expectNoAxeFaults(page, '[role="dialog"]');
  });
});

test.describe("on a laptop 1366 px wide", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test("the list fits, and its search and its tools share a row", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signInAs(page, "SUPPORT", { fresh: true });
    const proforma = await putInCabinet(
      page,
      await demoPaper("pi-so-0051.pdf", "dambera proforma.pdf"),
      "PROFORMA_INVOICE",
    );
    const { orderNo } = await storeNewDraft();
    await attachToOrder(page, orderNo, proforma);
    await page.goto("/documents");
    await expect(page.getByRole("link", { name: orderNo })).toBeVisible();
    await untilQuiet(page);

    const list = page.getByRole("region", {
      name: "Your documents, scrollable table",
    });
    expect(
      await list.evaluate((frame) => frame.scrollWidth - frame.clientWidth),
    ).toBeLessThanOrEqual(1);
    const feet: number[] = [];
    for (const part of [
      searchOf(page),
      page.getByRole("button", { name: /^More filters/ }),
      page.getByRole("button", { name: "More", exact: true }),
    ]) {
      const box = await part.boundingBox();
      if (!box) throw new Error("a part of the bar is not drawn");
      feet.push(box.y + box.height);
    }
    expect(Math.max(...feet) - Math.min(...feet)).toBeLessThanOrEqual(1);
  });
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("the name of a file that is one long word breaks inside its column, and what a search did not find is said in full", async ({
    page,
  }) => {
    const name = `purchase_order_scan_${"0123456789".repeat(5)}.pdf`;
    await signInAs(page, "SUPPORT", { fresh: true });
    await sendDocument(
      page,
      await demoPaper("po-letter-so-0120-scanned.pdf", name),
    );
    await page.goto("/documents");
    const upload = documentOf(page, name);
    await expect(upload).toBeVisible();
    const link = await upload.boundingBox();
    const cell = await page
      .getByRole("cell")
      .filter({ has: upload })
      .boundingBox();
    if (!link || !cell) throw new Error("the row is not drawn");
    expect(link.x + link.width).toBeLessThanOrEqual(cell.x + cell.width);

    await searchOf(page).fill("nothing like this");
    const words = page.getByText(NOTHING_FOUND);
    await expect(words).toBeVisible();
    expect(await wordsAreCut(words)).toBe(false);
  });
});

test("the system admin is refused the page and the list", async ({ page }) => {
  await signInAs(page, "SYSTEM_ADMIN");
  await page.goto("/documents");
  await expect(
    page.getByText("You do not have access", { exact: true }),
  ).toBeVisible();
  await checkPage(page);
  await expectRefused("SYSTEM_ADMIN", "GET", "/documents");
  await expectRefused("SYSTEM_ADMIN", "GET", "/documents/filters");
});
