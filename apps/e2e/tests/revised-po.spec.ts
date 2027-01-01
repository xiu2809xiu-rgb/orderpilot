import type { Page } from "@playwright/test";
import {
  checkPage,
  coverNewOrder,
  expect,
  expectNoAxeFaultsInBothThemes,
  holdShortOrder,
  orderNow,
  orderThatWaitsForPo,
  revisePo,
  sendPi,
  sendPiOfNewOrder,
  signInAs,
  test,
} from "../src/index.js";

// P-90, the customer's revised PO. The order leads to a form that holds its own
// values. One button shows what the new PO would change and saves nothing, and
// only the button under the differences makes it the order's next PO version.

const ENTER = { name: "Enter a revised PO" };
const COMPARE = { name: "See what changes" };

const quantity = (page: Page, line: number) =>
  page.getByRole("textbox", { name: `Quantity, line ${String(line)}` });
const panelOf = (page: Page, version: number) =>
  page.getByRole("region", {
    name: `What changes with PO version ${String(version)}`,
  });
const confirmIt = (page: Page, version: number) =>
  panelOf(page, version).getByRole("button", {
    name: `Confirm PO version ${String(version)}`,
  });
const versions = (page: Page) =>
  page
    .getByRole("list", { name: "PO versions, newest first" })
    .getByRole("listitem");

/** Opens the form at its own address, with its first line there to type over. */
async function openForm(page: Page, orderNo: string): Promise<void> {
  await signInAs(page, "SUPPORT");
  await page.goto(`/orders/${orderNo}/revised-po`);
  await expect(quantity(page, 1)).toBeVisible();
}

test.describe("Entering a revised PO", () => {
  test("Support types over what the new PO says differently, and only Confirm saves it", async ({
    page,
  }) => {
    const { orderNo, externalDocumentNo } = await holdShortOrder();
    await signInAs(page, "SUPPORT");
    await page.goto(`/orders/${orderNo}?tab=versions`);
    await page
      .getByRole("tabpanel", { name: "Versions" })
      .getByRole("link", ENTER)
      .click();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: `Revised PO for ${orderNo}`,
      }),
    ).toBeVisible();

    await test.step("the customer and the PO number are the order's, and nothing differs yet", async () => {
      const po = page.getByRole("textbox", { name: /^Customer PO number/ });
      await expect(po).toHaveValue(externalDocumentNo);
      await expect(po).not.toBeEditable();
      await expect(
        page.getByRole("textbox", { name: "Customer", exact: true }),
      ).not.toBeEditable();
      await expect(
        page.getByRole("button", COMPARE),
      ).toHaveAccessibleDescription(
        "Change something first: so far this is PO version 1.",
      );
      await checkPage(page);
    });

    await test.step("what changes is shown before anything is saved", async () => {
      await quantity(page, 1).fill("400");
      await quantity(page, 2).fill("100");
      await page.getByRole("button", COMPARE).click();
      const panel = panelOf(page, 2);
      await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
      await expect(
        panel.getByRole("cell", { name: /60,000 to 400/ }),
      ).toBeVisible();
      await expect(
        panel.getByRole("cell", { name: /39,999 to 100/ }),
      ).toBeVisible();
      await expect(
        panel.getByText(
          "You cannot undo this. The order goes to the stock check, and PO version 1 stays readable.",
        ),
      ).toBeVisible();
      await expectNoAxeFaultsInBothThemes(page, "main");
    });

    await test.step("Keep editing goes back to what was typed", async () => {
      await panelOf(page, 2)
        .getByRole("button", { name: "Keep editing" })
        .click();
      await expect(panelOf(page, 2)).toHaveCount(0);
      await expect(page.getByRole("button", COMPARE)).toBeFocused();
      await expect(quantity(page, 1)).toHaveValue("400");
      expect((await orderNow(orderNo)).poVersionNo).toBe(1);
    });

    await test.step("Confirm makes it PO version 2, and the stock is checked again", async () => {
      await page.getByRole("button", COMPARE).click();
      await confirmIt(page, 2).click();
      await expect(
        page.getByText(`PO version 2 saved on ${orderNo}`),
      ).toBeVisible();
      await expect(page).toHaveURL(
        new URL(`/orders/${orderNo}?tab=versions`, page.url()).href,
      );
      await expect(versions(page)).toHaveCount(2);
      await expect(versions(page).first()).toContainText("PO version 2");
      const card = page.locator("dl", { has: page.getByText("Current Stage") });
      await expect(
        card.getByText("Product manager", { exact: true }),
      ).toBeVisible();
    });

    await test.step("the next one starts from PO version 2", async () => {
      await page.goto(`/orders/${orderNo}/revised-po`);
      await expect(quantity(page, 1)).toHaveValue("400");
      await expect(
        page.getByRole("button", COMPARE),
      ).toHaveAccessibleDescription(
        "Change something first: so far this is PO version 2.",
      );
    });
  });

  test("a PO version that somebody else confirmed meanwhile is named before the next one is saved", async ({
    page,
  }) => {
    const { orderNo, externalDocumentNo } = await holdShortOrder();
    await openForm(page, orderNo);
    await quantity(page, 1).fill("400");
    await revisePo(orderNo, externalDocumentNo, "3");
    // The page hears of it, and leaves alone what was typed.
    await expect(
      page.getByRole("button", { name: "Show the latest" }),
    ).toBeVisible();
    await expect(quantity(page, 1)).toHaveValue("400");
    await page.getByRole("button", COMPARE).click();
    await expect(
      panelOf(page, 3).getByText(
        /^PO version 2 was confirmed after you began\./,
      ),
    ).toBeVisible();
    await confirmIt(page, 3).click();
    await expect(
      page.getByText(`PO version 3 saved on ${orderNo}`),
    ).toBeVisible();
    await expect(versions(page)).toHaveCount(3);
  });

  test("what was typed comes back, also over a PO version that was confirmed since", async ({
    page,
  }) => {
    const { orderNo, externalDocumentNo } = await holdShortOrder();
    await openForm(page, orderNo);
    await quantity(page, 1).fill("400");
    await page.getByRole("link", { name: "My tasks" }).first().click();
    await page.getByRole("button", { name: "Leave this page" }).click();
    await expect(page).toHaveURL((url) => url.pathname === "/workflows");
    await revisePo(orderNo, externalDocumentNo, "3");

    await page.goto(`/orders/${orderNo}/revised-po`);
    await expect(quantity(page, 1)).toHaveValue("400");
    await expect(
      page.getByText(
        "PO version 2 was confirmed after you typed this. What you typed is compared with it now.",
      ),
    ).toBeVisible();
    await checkPage(page);
    await page.getByRole("button", COMPARE).click();
    await expect(
      panelOf(page, 3).getByText(
        /^PO version 2 was confirmed after you began\./,
      ),
    ).toBeVisible();
    await confirmIt(page, 3).click();
    await expect(
      page.getByText(`PO version 3 saved on ${orderNo}`),
    ).toBeVisible();

    // It is saved, so the next one starts from the order and not from what was typed.
    await page.goto(`/orders/${orderNo}/revised-po`);
    await expect(page.getByRole("button", COMPARE)).toHaveAccessibleDescription(
      "Change something first: so far this is PO version 3.",
    );
  });

  test("an order whose PI has gone out says so, and has no way to enter one", async ({
    page,
  }) => {
    const orderNo = await sendPiOfNewOrder();
    await signInAs(page, "SUPPORT");
    await page.goto(`/orders/${orderNo}/revised-po`);
    await expect(page).toHaveURL(
      (url) => url.pathname === `/orders/${orderNo}`,
    );
    await expect(
      page.getByText(
        "Entered here and submitted. Its PI has gone out, so a revised PO cannot change it.",
      ),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Versions" }).click();
    await expect(versions(page)).toHaveCount(1);
    await expect(page.getByRole("link", ENTER)).toHaveCount(0);
    await checkPage(page);
  });

  test("a PI that goes out while somebody types is named at Confirm, and what was typed stays", async ({
    page,
  }) => {
    const orderNo = await coverNewOrder();
    await openForm(page, orderNo);
    await quantity(page, 1).fill("3");
    await sendPi(orderNo);
    await page.getByRole("button", COMPARE).click();
    await confirmIt(page, 2).click();
    const refusal = panelOf(page, 2).getByRole("alert");
    await expect(refusal).toContainText("PO version 2 was not saved");
    await expect(refusal).toContainText(
      "The PI has gone out. Reverse and reissue it before confirming a new PO version.",
    );
    await expect(
      panelOf(page, 2).getByRole("link", { name: `Open ${orderNo}` }),
    ).toBeVisible();
    await expectNoAxeFaultsInBothThemes(page, "main");
    await panelOf(page, 2)
      .getByRole("button", { name: "Keep editing" })
      .click();
    await expect(quantity(page, 1)).toHaveValue("3");
    expect((await orderNow(orderNo)).poVersionNo).toBe(1);
  });

  test("a role that may not change an order reads that", async ({ page }) => {
    const { orderNo } = await holdShortOrder();
    await signInAs(page, "WAREHOUSE");
    await page.goto(`/orders/${orderNo}/revised-po`);
    await expect(
      page.getByText("Your role cannot change orders."),
    ).toBeVisible();
    await expect(page.getByRole("button", COMPARE)).toHaveCount(0);
  });
});

test.describe("Entering a revised PO on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("the order that waits for it leads there, and every button is large enough to tap", async ({
    page,
  }) => {
    const { orderNo } = await orderThatWaitsForPo();
    await signInAs(page, "SUPPORT");
    await page.goto(`/orders/${orderNo}`);
    const enter = page.getByRole("link", ENTER);
    await expect(enter).toBeVisible();
    expect((await enter.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await enter.tap();

    await quantity(page, 1).fill("400");
    await quantity(page, 2).fill("100");
    const compare = page.getByRole("button", COMPARE);
    expect((await compare.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await compare.tap();

    const buttons = panelOf(page, 2).getByRole("button");
    await expect(buttons).toHaveText(["Confirm PO version 2", "Keep editing"]);
    for (const button of await buttons.all()) {
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await checkPage(page);
    await confirmIt(page, 2).tap();
    await expect(
      page.getByText(`PO version 2 saved on ${orderNo}`),
    ).toBeVisible();
  });
});
