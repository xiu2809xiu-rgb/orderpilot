import type { Page } from "@playwright/test";
import { chooseWriter, discardIfOpen, storeRequest } from "../src/drafts.js";
import {
  coverNewOrder,
  expect,
  holdShortOrder,
  orderThatWaitsForPo,
  revisePo,
  sendPi,
  signInAs,
  untilQuiet,
} from "../src/index.js";
import { deleteMail, mailWithSubject } from "../src/mail.js";
import { test } from "../src/picture.js";

// Asking for a revised PO (P-90): Support's way from the task to the sent
// message, and what the Product manager who found the stock short sees. Then
// the page that enters the PO the customer sends back, and the ways to it.

const SIZES = [
  { size: "1440", tall: 1500, use: { viewport: { width: 1440, height: 900 } } },
  {
    size: "390",
    tall: 2300,
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

const ask = (page: Page) =>
  page.getByRole("link", { name: "Ask for a revised PO" }).first();

async function openOrder(page: Page, orderNo: string) {
  await page.goto(`/orders/${orderNo}`);
  await expect(page.getByRole("region", { name: "Order lines" })).toBeVisible();
  await untilQuiet(page);
}

const quantity = (page: Page, line: number) =>
  page.getByRole("textbox", { name: `Quantity, line ${String(line)}` });

/** Types what the new PO says, and asks what it changes. */
async function compare(page: Page, version: number, first: string) {
  await quantity(page, 1).fill(first);
  await page.getByRole("button", { name: "See what changes" }).click();
  const panel = page.getByRole("region", {
    name: `What changes with PO version ${String(version)}`,
  });
  await expect(panel.getByRole("button", { name: /^Confirm/ })).toBeVisible();
  await untilQuiet(page);
  return panel;
}

async function openSteps(page: Page, orderNo: string) {
  await page.goto(`/workflows/orders/${orderNo}`);
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible();
  await untilQuiet(page);
}

for (const { size, tall, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    let draftId: string | null = null;
    let subject: string | null = null;
    test.afterEach(async () => {
      if (draftId) await discardIfOpen(draftId);
      if (subject) {
        const sent = await mailWithSubject(subject);
        await deleteMail(sent.map((message) => message.id));
      }
      draftId = null;
      subject = null;
    });

    test("Support, from the task to the sent message", async ({
      page,
      picture,
    }) => {
      const order = await holdShortOrder();
      subject = `Please revise your order ${order.externalDocumentNo}`;
      await signInAs(page, "SUPPORT");
      await page.goto("/");
      await expect(ask(page)).toBeVisible();
      await untilQuiet(page);
      await picture(`revised-po-home-${size}`);

      await page.goto("/workflows");
      await expect(ask(page)).toBeVisible();
      await untilQuiet(page);
      await picture(`revised-po-tasks-${size}`);

      await openSteps(page, order.orderNo);
      await picture(`revised-po-steps-${size}`);

      await openOrder(page, order.orderNo);
      await picture(`revised-po-order-${size}`);

      await ask(page).click();
      const question = page.getByRole("dialog", {
        name: "Ask for a revised PO",
      });
      await expect(question).toBeVisible();
      await untilQuiet(page);
      await picture(`revised-po-question-${size}`);

      draftId = await chooseWriter(
        page,
        "Ask for a revised PO",
        "Draft with AI",
      );
      const card = page.getByRole("article").first();
      await expect(card.getByRole("heading")).toBeFocused();
      await untilQuiet(page);
      // The page scrolls in a panel of its own, so a taller window shows it whole.
      await page.setViewportSize({ width: use.viewport.width, height: tall });
      await picture(`revised-po-message-${size}`);

      await page.setViewportSize(use.viewport);
      await card.getByRole("button", { name: "Send" }).click();
      const last = page.getByRole("dialog", { name: "Send this message?" });
      await expect(last).toBeVisible();
      await picture(`revised-po-send-${size}`);
      await last.getByRole("button", { name: "Send" }).click();

      await expect(card.getByText(/Sent by /)).toBeVisible();
      await page.setViewportSize({ width: use.viewport.width, height: tall });
      await expect(
        page.getByRole("link", { name: "Enter a revised PO" }),
      ).toBeVisible();
      await picture(`revised-po-sent-${size}`);
    });

    test("Support, with a request from before the PO was revised", async ({
      page,
      picture,
    }) => {
      const { orderNo, externalDocumentNo } = await holdShortOrder();
      draftId = await storeRequest(orderNo);
      await revisePo(orderNo, externalDocumentNo, "5000");
      await signInAs(page, "SUPPORT");
      await page.goto(`/orders/${orderNo}?tab=messages`);
      const card = page.getByRole("article").first();
      await expect(card.getByText(/not today's/)).toBeVisible();
      await untilQuiet(page);
      await page.setViewportSize({ width: use.viewport.width, height: tall });
      await picture(`revised-po-old-${size}`);
      await page.setViewportSize(use.viewport);
      await card.getByRole("button", { name: "Send" }).click();
      await expect(
        page.getByRole("dialog", { name: "Send this message?" }),
      ).toBeVisible();
      await picture(`revised-po-old-send-${size}`);
    });

    test("Support enters the PO that the customer sent back", async ({
      page,
      picture,
    }) => {
      const { orderNo, externalDocumentNo } = await orderThatWaitsForPo();
      await signInAs(page, "SUPPORT");
      await openOrder(page, orderNo);
      await picture(`revised-po-waits-${size}`);
      await openSteps(page, orderNo);
      await picture(`revised-po-waits-steps-${size}`);
      await page.goto(`/orders/${orderNo}?tab=versions`);
      const tab = page.getByRole("tabpanel", { name: "Versions" });
      await expect(
        tab.getByRole("link", { name: "Enter a revised PO" }),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`revised-po-versions-${size}`);

      await page.goto(`/orders/${orderNo}/revised-po`);
      await expect(quantity(page, 1)).toBeVisible();
      await untilQuiet(page);
      await picture(`revised-po-form-${size}`);
      await quantity(page, 2).fill("100");
      await compare(page, 2, "400");
      await picture(`revised-po-panel-${size}`);
      await page.setViewportSize({ width: use.viewport.width, height: tall });
      await picture(`revised-po-panel-whole-${size}`);

      // Somebody else confirms one while this one is being typed.
      await page.setViewportSize(use.viewport);
      await page.getByRole("button", { name: "Keep editing" }).click();
      await revisePo(orderNo, externalDocumentNo, "3");
      await expect(
        page.getByRole("button", { name: "Show the latest" }),
      ).toBeVisible();
      await compare(page, 3, "401");
      await picture(`revised-po-meanwhile-${size}`);

      // It is left there, and comes back over the newer one.
      await page.goto(`/orders/${orderNo}`);
      await page.goto(`/orders/${orderNo}/revised-po`);
      await expect(
        page.getByText(/^PO version 2 was confirmed after you typed this\./),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`revised-po-typed-over-${size}`);
    });

    test("an order that no longer takes one says why", async ({
      page,
      picture,
    }) => {
      const orderNo = await coverNewOrder();
      await signInAs(page, "SUPPORT");
      await page.goto(`/orders/${orderNo}/revised-po`);
      await expect(quantity(page, 1)).toBeVisible();
      const panel = await compare(page, 2, "3");
      await sendPi(orderNo);
      await panel.getByRole("button", { name: /^Confirm/ }).click();
      await expect(panel.getByRole("alert")).toBeVisible();
      await picture(`revised-po-refused-${size}`);

      await page.goto(`/orders/${orderNo}?tab=versions`);
      await expect(page.getByText(/Its PI has gone out/)).toBeVisible();
      await untilQuiet(page);
      await picture(`revised-po-gone-${size}`);
    });

    test("the Product manager, who found it short", async ({
      page,
      picture,
    }) => {
      const { orderNo } = await holdShortOrder();
      await signInAs(page, "PRODUCT_MANAGER");
      await openOrder(page, orderNo);
      await picture(`revised-po-product-manager-${size}`);
      await openSteps(page, orderNo);
      await picture(`revised-po-product-manager-steps-${size}`);
    });
  });
}
