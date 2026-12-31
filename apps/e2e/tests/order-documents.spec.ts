import type { Page } from "@playwright/test";
import { expect, expectNoAxeFaults, signInAs, test } from "../src/index.js";

// What the Documents and Checks tabs of a sample order say of its papers, from
// the results that the API really sends (#810): each names what it was compared
// with, a check that still waits is no difference, and the packing list has the
// quantities that it prints. The same orders carry the same papers on every day.

async function openTab(page: Page, orderNo: string, tab: string) {
  await page.goto(`/orders/${orderNo}?tab=${tab}`);
  await expect(page.getByRole("tabpanel")).toBeVisible();
}

/** The row of one document, by its name and the start of its number. */
const paper = (page: Page, nameAndNumber: RegExp) =>
  page.locator(".od-doc").filter({ hasText: nameAndNumber });

test.describe("The papers of a sample order", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, "SUPPORT");
  });

  test("a paper whose next check waits says no difference", async ({
    page,
  }) => {
    // Its invoice has not come and its bill of lading is late.
    await openTab(page, "SO-0024", "documents");
    for (const name of [/Proforma invoice PI-/, /Packing list PL-/]) {
      const row = paper(page, name);
      await expect(row.getByText("Matches the PO")).toBeVisible();
      await expect(
        row.getByText(/0 found a difference, 1 waits for another document/),
      ).toBeVisible();
    }
    await expect(
      paper(page, /Customer PO PO-/).getByText("Differs from Business Central"),
    ).toBeVisible();
    await expect(page.getByText("Differs from the PO")).toHaveCount(0);
    // Four came. The bill of lading is still to come.
    await expect(
      page.getByRole("tab", { name: /^Documents\s*4$/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: /^Checks/ }),
    ).toHaveAccessibleDescription(
      "7 checks, 2 found differences, 1 waits for a document, 1 waits for an overdue document",
    );
    await expectNoAxeFaults(page, "main");
  });

  test("an invoice and an air waybill name what they were compared with", async ({
    page,
  }) => {
    await openTab(page, "SO-0007", "documents");
    await expect(
      paper(page, /Sales invoice SI-/).getByText(
        "Matches the proforma invoice",
      ),
    ).toBeVisible();
    await expect(
      paper(page, /Air waybill/).getByText("Matches the packing list"),
    ).toBeVisible();
  });

  test("a paper that waits for a person says why its fields cannot be confirmed", async ({
    page,
  }) => {
    await openTab(page, "SO-0041", "documents");
    const packingList = paper(page, /Packing list PL-/);
    await expect(packingList.getByText("To confirm")).toBeVisible();
    await expect(packingList.getByText("Differs from the PO")).toBeVisible();
    await expect(
      page.getByText(/^The documents of a sample order were never uploaded/),
    ).toBeVisible();
  });

  test("a packing list differs on the one line that prints another quantity", async ({
    page,
  }) => {
    await openTab(page, "SO-0041", "checks");
    const check = page.locator(".od-check").filter({ hasText: "PL-0041" });
    await expect(check.getByText("1 mismatch", { exact: true })).toBeVisible();
    const rows = check.getByRole("region").locator("tbody tr");
    const cells = await rows.evaluateAll((lines) =>
      lines.map((line) =>
        [...line.querySelectorAll("td")].slice(2).map((td) => td.textContent),
      ),
    );
    expect(cells).toEqual([
      ["120", "108", "Notify Warehouse"],
      ["4", "4", "Match"],
      ["30", "30", "Match"],
    ]);
  });
});
