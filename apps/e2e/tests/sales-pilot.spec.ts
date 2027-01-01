import { randomInt } from "node:crypto";
import { DEMO_PERSONAS, type StockCheckInput } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { chooseWriter, discardIfOpen } from "../src/drafts.js";
import {
  checkPage,
  customerPoSheet,
  decideTheFields,
  expect,
  expectRefused,
  orderNow,
  signInAs,
  test,
} from "../src/index.js";
import { deleteMail, mailWithSubject } from "../src/mail.js";

// E2E #1, the sales pilot (docs/agile/hero-journey.md). One order goes from the
// customer's PO to the PI, through the people who hold it in turn. The PO asks
// for more than there is, so the order is held until the customer's revised PO
// has joined it. The reminder, the packing list that differs and the late order
// are on sample orders: a stored order is reminded of after hours, no check runs
// on its documents yet, and a new one is never late.
//
// Each person finds the order in My tasks, which draws the first 100 tasks of a
// role. On a stack that has run these tests very often, the newest one is no
// longer among them. CI starts from an empty one.

const { SUPPORT, PRODUCT_MANAGER } = DEMO_PERSONAS;
const READ_WITHIN = { timeout: 45_000 };
const ORDERED = 1_000;

/** The line of My tasks that is about an order. */
const taskOn = (page: Page, orderNo: string) =>
  page.getByRole("listitem").filter({ hasText: orderNo });

/** The Product manager opens their stock check of an order from My tasks. */
async function openStockCheck(page: Page, orderNo: string): Promise<void> {
  await signInAs(page, "PRODUCT_MANAGER");
  await page.goto("/workflows");
  await taskOn(page, orderNo).getByRole("link", { name: "Open order" }).click();
}

test.describe("The sales pilot", () => {
  let draftId: string | null = null;
  let mail: string[] = [];

  test.afterEach(async () => {
    if (draftId) await discardIfOpen(draftId);
    await deleteMail(mail);
    draftId = null;
    mail = [];
  });

  test("a PO that asks for more than there is becomes an order whose PI has gone out", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const poNumber = `E2E-${String(Date.now())}-${String(randomInt(1000, 9999))}`;
    let orderNo = "";
    let available = 0;

    await test.step("Support sends the PO, and two of its fields need a second look", async () => {
      // A fresh sign-in has an allowance of uploads of its own.
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto("/upload");
      await page
        .locator('input[type="file"]')
        .setInputFiles(customerPoSheet(poNumber, ORDERED));
      await page
        .getByRole("radio", { name: "Synthetic demo data: I made this file" })
        .click();
      await page.getByRole("button", { name: "Read with Spark" }).click();
      const type = page.getByRole("region", { name: "Document type" });
      await expect(type).toContainText("Customer PO", READ_WITHIN);
      await type.getByRole("button", { name: "Confirm type" }).click();
      await expect(page.getByText(/ 2 to check first\.$/)).toBeVisible(
        READ_WITHIN,
      );
      await decideTheFields(page, (label) => {
        throw new Error(`The PO prints ${label}.`);
      });
      await page.getByRole("button", { name: "Confirm the document" }).click();
      await expect(
        page.getByRole("heading", { name: "Confirmed by you" }),
      ).toBeFocused();
      await checkPage(page);
    });

    await test.step("the order is made from it, and submitted", async () => {
      await page.getByRole("link", { name: "Create order" }).click();
      const source = page.getByRole("region", {
        name: "From the PO",
        exact: true,
      });
      await expect(source).toContainText(
        "Matched on its number: C-0001 Quillon Harbour Traders.",
        { timeout: 30_000 },
      );
      await expect(source).toContainText(
        /Matched to I-0001 .+ by part number\./,
      );
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page).toHaveURL(/\/orders\/SO-\d{8}-\d{4}$/);
      orderNo = new URL(page.url()).pathname.split("/").pop() ?? "";
      const submit = page.getByRole("button", {
        name: "Submit order",
        exact: true,
      });
      await expect(submit).not.toHaveAttribute("aria-disabled", "true");
      await submit.click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Submit order" })
        .click();
      await expect(
        page.getByText("Submitted. Held at Product manager"),
      ).toBeVisible();
      await checkPage(page);
    });

    await test.step("the Product manager alone says that the stock is short", async () => {
      await expectRefused(
        "SUPPORT",
        "POST",
        `/workflows/orders/${orderNo}/stock-check`,
        { stockCoversOrder: true } satisfies StockCheckInput,
      );
      available = Number((await orderNow(orderNo)).shortage?.availableStock);
      expect(available).toBeGreaterThan(0);
      expect(available).toBeLessThan(ORDERED);
      await openStockCheck(page, orderNo);
      const line = page.getByRole("row").filter({ hasText: "I-0001" });
      await expect(line).toContainText("1,000");
      await expect(line).toContainText(String(available));
      await expect(line).toContainText("Less than ordered");
      await page
        .getByRole("button", { name: "No, the stock is short" })
        .click();
      await expect(
        page.getByText(/^Answered: the stock is short\./),
      ).toBeVisible();
      await checkPage(page);
    });

    await test.step("Support asks the customer for a revised PO", async () => {
      await signInAs(page, "SUPPORT");
      await page.goto("/workflows");
      await taskOn(page, orderNo)
        .getByRole("link", { name: "Ask for a revised PO" })
        .click();
      draftId = await chooseWriter(
        page,
        "Ask for a revised PO",
        "Draft with AI",
      );
      const message = page.getByRole("article").first();
      await expect(message).toContainText(
        `you ordered 1,000, we can supply ${String(available)}`,
      );
      await message.getByRole("button", { name: "Send" }).click();
      await page
        .getByRole("dialog", { name: "Send this message?" })
        .getByRole("button", { name: "Send" })
        .click();
      await expect(message.getByText(/Sent by /)).toBeVisible();
      const arrived = await mailWithSubject(
        `Please revise your order ${poNumber}`,
      );
      mail = arrived.map(({ id }) => id);
      expect(arrived).toHaveLength(1);
    });

    await test.step("the revised PO joins the same order as PO version 2", async () => {
      await page.getByRole("link", { name: "Enter a revised PO" }).click();
      await page
        .getByRole("textbox", { name: "Quantity, line 1" })
        .fill(String(available));
      await page.getByRole("button", { name: "See what changes" }).click();
      const confirm = page.getByRole("button", {
        name: "Confirm PO version 2",
      });
      await expect(confirm).toBeVisible();
      await checkPage(page);
      await confirm.click();
      await expect(
        page.getByText(`PO version 2 saved on ${orderNo}`),
      ).toBeVisible();
    });

    await test.step("the stock covers it now, so Support sends the PI", async () => {
      await openStockCheck(page, orderNo);
      await page
        .getByRole("button", { name: "Yes, it covers the order" })
        .click();
      await expect(
        page.getByText(/^Answered: the stock covers the order\./),
      ).toBeVisible();
      await signInAs(page, "SUPPORT");
      await page.goto("/workflows");
      await taskOn(page, orderNo)
        .getByRole("link", { name: "Open order" })
        .click();
      await page.getByRole("button", { name: "Mark PI as sent" }).click();
      await expect(page.getByText(/^Latest: /)).toContainText(
        `${SUPPORT} marked Pro forma invoice sent as done`,
      );
      await checkPage(page);
    });

    await test.step("the tracker says where the order stands, who holds it and who did what", async () => {
      await signInAs(page, "APPROVER");
      await page.goto(`/orders?search=${orderNo}`);
      const row = page.getByRole("row").filter({ hasText: orderNo });
      await expect(row.getByText("Held at Finance")).toBeVisible();
      await row.getByRole("link", { name: orderNo, exact: true }).click();
      const head = page.locator(".od-status");
      await expect(head).toContainText("Waiting for payment");
      await expect(head).toContainText("Finance");
      await checkPage(page);
      await head.getByRole("link", { name: "All steps" }).click();
      const history = page.getByRole("region", { name: "Timeline" });
      for (const [step, who] of [
        ["Fields confirmed", SUPPORT],
        ["Stock checked", PRODUCT_MANAGER],
        ["Pro forma invoice sent", SUPPORT],
      ] as const) {
        await expect(
          history
            .getByRole("listitem")
            .filter({ hasText: `Step done: ${step}` }),
        ).toContainText(who);
      }
      await checkPage(page);
    });

    await test.step("the audit trail holds each act on the order and the refused one, who did it and when, unbroken", async () => {
      await signInAs(page, "SYSTEM_ADMIN");
      await page.goto(`/audit?entity=Order&id=${orderNo}`);
      for (const [act, times] of [
        [`${SUPPORT} created draft order ${orderNo}`, 1],
        [`${SUPPORT} submitted order ${orderNo}`, 1],
        [`${SUPPORT} was refused STOCK_CHECKED on ${orderNo}`, 1],
        [`${PRODUCT_MANAGER}: STOCK_CHECKED on ${orderNo}`, 2],
        [`${SUPPORT} confirmed PO version 2 of order ${orderNo}`, 1],
        [`${SUPPORT}: PI_SENT on ${orderNo}`, 1],
      ] as const) {
        const rows = page.getByRole("row").filter({ hasText: act });
        await expect(rows).toHaveCount(times);
        for (const row of await rows.all()) {
          await expect(row.locator("time")).toHaveAttribute(
            "datetime",
            /^\d{4}-\d{2}-\d{2}T/,
          );
        }
      }
      await checkPage(page);
      await page.getByRole("button", { name: "Check the chain" }).click();
      await expect(
        page.getByText(/^Verified up to sequence \d+$/),
      ).toBeVisible();
    });
  });

  test("on the samples, a task left waiting was reminded of and a packing list that differs is flagged", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/workflows/reminders");
    const reminder = taskOn(page, "SO-")
      .filter({ has: page.getByText("Sent", { exact: true }) })
      .first();
    await expect(reminder).toBeVisible();
    await expect(reminder).toContainText(/Passes up .+ if nobody acts/);

    await page.goto("/orders/SO-0041?tab=checks");
    await expect(
      page.locator(".od-status").getByText("Packing list differs from the PO"),
    ).toBeVisible();
    await expect(
      page
        .getByRole("tabpanel", { name: /^Checks/ })
        .getByText("1 mismatch", { exact: true }),
    ).toBeVisible();

    await page.goto("/orders?source=sample");
    await expect(page.getByText(/^\d+ d late$/).first()).toBeVisible();
  });
});
