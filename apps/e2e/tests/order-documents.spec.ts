import type { Page } from "@playwright/test";
import { expect, expectNoAxeFaults, signInAs, test } from "../src/index.js";

// What the page of a sample order says of its papers, from the results that the
// API really sends (#810): each names what it was compared with, a check that
// still waits is no difference, and the check of a packing list has the
// quantities that the paper prints. The same orders carry the same papers on
// every day.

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
      paper(page, /Customer PO PO-/).getByText("A check found a difference"),
    ).toBeVisible();
    await expect(page.getByText(/^Differs from/)).toHaveCount(0);
    // What the colour of a rule says is said in words too.
    await expect(
      paper(page, /Packing list PL-/).getByText(
        "Packing List against Bill of Lading / Air Waybill (sample result): waits for an overdue document",
      ),
    ).toBeVisible();
    // Its price is not the item catalogue's, and that holds no order.
    await expect(page.locator(".od-status-sentence")).toHaveCount(0);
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
    // Its stage has the name of what is wrong, and the head says it once.
    await expect(
      page.locator(".od-status").getByText(/packing list differs from the PO/i),
    ).toHaveText("Packing list differs from the PO");
  });

  test("the head of the page names the papers that differ when the stage does not", async ({
    page,
  }) => {
    await page.goto("/orders/SO-0069");
    const head = page.locator(".od-status");
    await expect(head.getByText("Proforma invoice to send")).toBeVisible();
    await expect(head.locator(".od-status-sentence")).toHaveText(
      "The proforma invoice differs from the PO.",
    );
  });

  test("an order that nothing holds is on track, though a price is not the catalogue's", async ({
    page,
  }) => {
    await openTab(page, "SO-0060", "checks");
    await expect(
      page.getByRole("tab", { name: /^Checks/ }),
    ).toHaveAccessibleDescription("4 checks, 1 found a difference");
    await expect(page.getByText("On track", { exact: true })).toBeVisible();
    await expect(page.locator("ol[data-tone]")).toHaveAttribute(
      "data-tone",
      "normal",
    );
    await expect(page.locator(".od-status-sentence")).toHaveCount(0);
  });

  test("the person whose task it is to confirm the fields reads why it cannot be done", async ({
    page,
  }) => {
    await page.goto("/orders/SO-0102");
    await expect(
      page.getByText(
        "A document of this order waits for a person to confirm its fields. The documents of a sample order were never uploaded, so their fields cannot be confirmed.",
      ),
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

test.describe("The papers of a sample order on the narrowest phone", () => {
  test.use({
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
  });

  test("every chip stays on the page, whole", async ({ page }) => {
    await signInAs(page, "SUPPORT");
    for (const [orderNo, words] of [
      ["SO-0024", "Marked done, but no copy is on record"],
      ["SO-0007", "Matches the proforma invoice"],
    ] as const) {
      await openTab(page, orderNo, "documents");
      await expect(page.getByText(words, { exact: true })).toBeVisible();
      const outside = await page
        .locator('.od-doc-state [data-slot="badge"]')
        .evaluateAll((chips) =>
          chips
            .filter((chip) => {
              const row = chip.closest(".od-doc")?.getBoundingClientRect();
              const box = chip.getBoundingClientRect();
              return (
                !row ||
                box.right > row.right + 0.5 ||
                chip.scrollWidth > chip.clientWidth + 1
              );
            })
            .map((chip) => chip.textContent),
        );
      expect(outside, orderNo).toEqual([]);
    }
  });
});
