import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import {
  callAs,
  expect,
  signInAs,
  submitNewOrder,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// Every dropdown (#728): the closed fields of each page that has one, and its
// open list. A browser draws the list of its own <select> outside the page, so
// on a version that still has those, only the closed fields are pictured.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/pi-so-0051.pdf",
);

type Role = Parameters<typeof signInAs>[1];

async function openPage(
  page: Page,
  role: Role,
  address: string,
  options?: Parameters<typeof signInAs>[2],
) {
  await signInAs(page, role, options);
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

/** Opens a field's list, and rests a mouse on its second row. False where the browser draws the list itself. */
async function openList(page: Page, field: Locator): Promise<boolean> {
  await field.scrollIntoViewIfNeeded();
  if (await field.evaluate((el) => el instanceof HTMLSelectElement)) {
    return false;
  }
  await field.click();
  await expect(page.getByRole("option").first()).toBeVisible();
  const onAPhone = (page.viewportSize()?.width ?? 0) < 640;
  if (!onAPhone) await page.getByRole("option").nth(1).hover();
  return true;
}

const field = (page: Page, name: string) =>
  page.getByRole("combobox", { name, exact: true });

const SIZES = [
  { size: "1440", use: { viewport: { width: 1440, height: 900 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);
    const onAPhone = size === "390";

    /** On a phone the filters of a list are behind a button. */
    async function showFilters(page: Page) {
      if (!onAPhone) return;
      await page
        .getByRole("button", { name: /^Filters/ })
        .first()
        .click();
      await untilQuiet(page);
    }

    test("the filters of a list", async ({ page, picture }) => {
      await openPage(page, "PRODUCT_MANAGER", "/master-data/items");
      await picture(`menus-items-${size}`);
      await showFilters(page);
      if (onAPhone) await picture(`menus-items-filters-${size}`);
      if (await openList(page, field(page, "Brand"))) {
        await picture(`menus-items-brand-${size}`);
        await page.keyboard.press("Escape");
        await openList(page, field(page, "Availability"));
        await picture(`menus-items-availability-${size}`);
      }
    });

    test("the tools of a list, and the menu of a row", async ({
      page,
      picture,
    }) => {
      await openPage(page, "PRODUCT_MANAGER", "/master-data/items");
      const card = page.locator(
        "[data-slot=popover-content], [data-slot=dropdown-menu-content]",
      );
      for (const [name, shot] of [
        ["Saved views", "views"],
        ["Columns", "columns"],
        ["More", "more"],
      ] as const) {
        await page.getByRole("button", { name, exact: true }).click();
        await expect(card).toBeVisible();
        await untilQuiet(page);
        await picture(`menus-items-${shot}-${size}`);
        await page.keyboard.press("Escape");
        await expect(card).toHaveCount(0);
      }
      const row = page.locator("main tbody tr").first();
      await row.getByRole("button").last().click();
      await expect(card).toBeVisible();
      await untilQuiet(page);
      await picture(`menus-items-row-${size}`);
    });

    test("the rows of a page", async ({ page, picture }) => {
      await openPage(page, "PRODUCT_MANAGER", "/master-data/items");
      const rows = field(page, "Rows per page");
      await rows.scrollIntoViewIfNeeded();
      await picture(`menus-rows-${size}`);
      if (await openList(page, rows)) {
        await picture(`menus-rows-open-${size}`);
      }
    });

    test("the audit trail's filters", async ({ page, picture }) => {
      await openPage(page, "SYSTEM_ADMIN", "/audit");
      await showFilters(page);
      await page.getByRole("button", { name: /^More filters/ }).click();
      await untilQuiet(page);
      await page.mouse.move(1, 1);
      await picture(`menus-audit-${size}`);
      if (await openList(page, field(page, "Role"))) {
        await picture(`menus-audit-role-${size}`);
        await page.keyboard.press("Escape");
        await openList(page, field(page, "Action"));
        await picture(`menus-audit-action-${size}`);
      }
    });

    test("the rule for data sent to AI", async ({ page, picture }) => {
      await openPage(page, "SYSTEM_ADMIN", "/governance?tab=ai");
      const last = field(page, "Classification");
      await last.scrollIntoViewIfNeeded();
      await picture(`menus-ai-rule-${size}`);
      if (await openList(page, last)) {
        await picture(`menus-ai-rule-open-${size}`);
      }
    });

    test("copying a role", async ({ page, picture }) => {
      await openPage(page, "SYSTEM_ADMIN", "/governance", { by: "password" });
      await page.getByRole("button", { name: "Copy a role" }).click();
      const from = field(page, "Copy from");
      await expect(from).toBeVisible();
      await untilQuiet(page);
      await page.mouse.move(1, 1);
      await picture(`menus-copy-role-${size}`);
      if (await openList(page, from)) {
        await picture(`menus-copy-role-open-${size}`);
      }
    });

    test("the type of a payment", async ({ page, picture }) => {
      const orderNo = await submitNewOrder();
      await openPage(page, "FINANCE", `/workflows/orders/${orderNo}`);
      const type = field(page, "Payment type");
      await type.scrollIntoViewIfNeeded();
      await picture(`menus-payment-${size}`);
      if (await openList(page, type)) {
        await picture(`menus-payment-open-${size}`);
      }
    });

    test("the type of a document", async ({ page, picture }) => {
      const original = await readFile(DEMO_PDF);
      await openPage(page, "SUPPORT", "/upload");
      await page.locator('input[type="file"]').setInputFiles({
        name: "scan 0042.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.concat([
          original,
          Buffer.from(`\n% picture ${randomUUID()}\n`),
        ]),
      });
      await page
        .getByRole("radio", { name: "Synthetic demo data: I made this file" })
        .click();
      await page.getByRole("button", { name: "Read with Spark" }).click();
      const change = page.getByRole("button", { name: "Change type" });
      await expect(change).toBeVisible({ timeout: 30_000 });
      await change.click();
      const type = page.getByLabel("Type of the document");
      await type.scrollIntoViewIfNeeded();
      await untilQuiet(page);
      await page.mouse.move(1, 1);
      await picture(`menus-document-type-${size}`);
      if (await openList(page, type)) {
        await picture(`menus-document-type-open-${size}`);
      }
    });

    test("the PO versions of an order", async ({ page, picture }) => {
      const orderNo = await submitNewOrder();
      const order = await callAs("SUPPORT", "GET", `/orders/${orderNo}`);
      const { externalDocumentNo, orderDate } = (
        order.body as {
          data: { externalDocumentNo: string; orderDate: string };
        }
      ).data;
      const sent = await callAs(
        "SUPPORT",
        "POST",
        `/orders/${orderNo}/po-versions`,
        {
          customerNo: "C-0001",
          externalDocumentNo,
          orderDate,
          shipmentDate: null,
          prepaymentPercent: "100",
          lines: [{ itemNo: "I-0001", quantity: "3", unitPrice: "857.00" }],
          confirmed: true,
          expectedPoVersionNo: 1,
        },
      );
      expect(sent.status).toBeLessThan(300);
      await openPage(page, "SUPPORT", `/orders/${orderNo}?tab=versions`);
      const from = page
        .getByRole("tabpanel", { name: "Versions" })
        .getByRole("combobox")
        .first();
      await expect(from).toBeVisible();
      await from.scrollIntoViewIfNeeded();
      await picture(`menus-versions-${size}`);
      if (!(await from.evaluate((el) => el instanceof HTMLSelectElement))) {
        await from.click();
        await expect(page.getByRole("option").first()).toBeVisible();
        await picture(`menus-versions-open-${size}`);
      }
    });

    test("a customer, in a form", async ({ page, picture }) => {
      await openPage(page, "SUPPORT", "/orders/new");
      await page.getByRole("combobox", { name: /^Customer/ }).click();
      await expect(page.getByRole("option").first()).toBeVisible();
      await untilQuiet(page);
      await picture(`menus-form-customer-${size}`);
    });

    test("the filters of the orders", async ({ page, picture }) => {
      await openPage(page, "SUPPORT", "/orders");
      await page
        .getByRole("button", { name: /^Filters/ })
        .first()
        .click();
      await untilQuiet(page);
      await openList(page, field(page, "Customer"));
      await picture(`menus-orders-customer-${size}`);
    });

    test("the shell's own menus", async ({ page, picture }) => {
      await openPage(page, "SUPPORT", "/");
      await page.getByRole("button", { name: "Demo role" }).click();
      await expect(page.getByRole("menuitem").first()).toBeVisible();
      await untilQuiet(page);
      await picture(`menus-demo-role-${size}`);
      if (onAPhone) return;
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: /^Account menu/ }).click();
      await expect(page.getByRole("menuitem").first()).toBeVisible();
      await untilQuiet(page);
      await picture(`menus-account-${size}`);
    });
  });
}

test.describe("a low laptop", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test("the demo roles", async ({ page, picture }) => {
    await openPage(page, "SUPPORT", "/");
    await page.getByRole("button", { name: "Demo role" }).click();
    await expect(page.getByRole("menuitem").first()).toBeVisible();
    await untilQuiet(page);
    await picture("menus-demo-role-1366");
  });

  test("the vendor, among the other filters", async ({ page, picture }) => {
    await openPage(page, "PRODUCT_MANAGER", "/master-data/items");
    await page.getByRole("button", { name: /^More filters/ }).click();
    await openList(page, field(page, "Vendor"));
    await picture("menus-items-vendor-1366");
  });

  test("the language of dictation", async ({ page, picture }) => {
    // A stand-in for the browser's speech recognition, which a test browser may not have.
    await page.addInitScript(() => {
      function SpeechRecognition() {
        return undefined;
      }
      SpeechRecognition.available = () => Promise.resolve("available");
      Object.assign(window, { SpeechRecognition });
    });
    await openPage(page, "SUPPORT", "/");
    await page.getByRole("button", { name: "Spark", exact: true }).click();
    const language = page.getByRole("combobox", { name: "Dictation language" });
    await expect(language).toBeVisible();
    await untilQuiet(page);
    await picture("menus-dictation-1366");
    if (await openList(page, language)) {
      await picture("menus-dictation-open-1366");
    }
  });
});
