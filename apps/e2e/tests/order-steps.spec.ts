import { DEMO_PERSONAS } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import {
  coverNewOrder,
  expect,
  packOrder,
  sendPiOfNewOrder,
  shortOrderToPack,
  signInAs,
  test,
} from "../src/index.js";

// #803: an order entered here says of each finished step when it was done and
// who did it, in the three places where a person follows it. Every step once
// carried the time of the last change, and OrderPilot as the one who did it.

const { SUPPORT, PRODUCT_MANAGER } = DEMO_PERSONAS;

/** The order's side panel, opened from its row on Orders. */
async function openQuickLook(page: Page, orderNo: string) {
  await page.goto(`/orders?search=${orderNo}`);
  await page.getByRole("button", { name: `Actions for ${orderNo}` }).click();
  await page.getByRole("menuitem", { name: "Quick look" }).click();
  const panel = page.getByRole("dialog");
  /** What the panel says of one step once it is pressed. */
  return async (step: string) => {
    await panel.getByRole("tab", { name: step, exact: true }).click();
    return panel.getByRole("tabpanel");
  };
}

test.describe("The steps of an order entered here", () => {
  test("say who finished each one, on their page, in the quick look and on the order's own page", async ({
    page,
  }) => {
    const orderNo = await sendPiOfNewOrder();
    await signInAs(page, "SUPPORT");

    await page.goto(`/workflows/orders/${orderNo}`);
    const timeline = page.getByRole("region", { name: "Timeline" });
    const line = (words: string) =>
      timeline.getByRole("listitem").filter({ hasText: words });
    await expect(line("Step done: Fields confirmed")).toContainText(SUPPORT);
    await expect(line("Step done: Stock checked")).toContainText(
      PRODUCT_MANAGER,
    );
    await expect(line("Step done: Pro forma invoice sent")).toContainText(
      SUPPORT,
    );
    // Nobody opens a task: the system does.
    await expect(line("Task for Finance: Payment confirmed")).toContainText(
      "OrderPilot",
    );

    const look = await openQuickLook(page, orderNo);
    await expect(await look("Step 2 of 9: Stock checked, Done")).toContainText(
      PRODUCT_MANAGER,
    );
    await expect(
      await look("Step 3 of 9: PI generated and sent, Done"),
    ).toContainText(SUPPORT);

    await page.goto(`/orders/${orderNo}`);
    await expect(page.getByText(/^Latest: /)).toContainText(
      `Latest: ${SUPPORT} marked Pro forma invoice sent as done`,
    );
  });

  test("name no act as the latest one once it has been taken back", async ({
    page,
  }) => {
    const orderNo = await coverNewOrder();
    await signInAs(page, "SUPPORT");
    await page.goto(`/orders/${orderNo}`);
    const latest = page.getByText(/^Latest: /);
    await expect(latest).toContainText(
      `${PRODUCT_MANAGER} marked Stock checked as done`,
    );
    const send = page.getByRole("button", { name: "Mark PI as sent" });
    await send.click();
    await expect(latest).toContainText(
      `${SUPPORT} marked Pro forma invoice sent as done`,
    );

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(send).toBeVisible();
    await expect(latest).toHaveCount(0);
  });

  test("leave the payment to come on credit terms after the goods are packed", async ({
    page,
  }) => {
    const orderNo = await shortOrderToPack();
    await packOrder(orderNo);
    await signInAs(page, "SUPPORT");

    await page.goto(`/workflows/orders/${orderNo}`);
    const steps = page.getByRole("region", { name: "Steps", exact: true });
    const step = (name: string) =>
      steps.getByRole("listitem").filter({ hasText: name });
    await expect(step("Packed")).toContainText("Done");
    await expect(step("Payment confirmed")).toContainText("To come");

    const look = await openQuickLook(page, orderNo);
    await expect(await look("Step 5 of 9: Goods packed, Done")).toContainText(
      DEMO_PERSONAS.WAREHOUSE,
    );
    await expect(
      await look("Step 4 of 9: Payment received, Later"),
    ).not.toContainText("Done");
  });
});
