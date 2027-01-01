import { randomInt } from "node:crypto";
import {
  errorEnvelopeSchema,
  existingOrderOf,
  salesOrderResponseSchema,
  type ConfirmPoVersionBody,
  type CreateSalesOrderBody,
  type PatchSalesOrderBody,
  type SubmitSalesOrderBody,
  type VoidSalesOrderBody,
} from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import {
  callAs,
  checkPage,
  expect,
  expectNoButton,
  expectRefused,
  apiUrl,
  holdButton,
  holdDown,
  signInAs,
  test,
} from "../src/index.js";

// P-49: New order and draft editing. An allowed role creates a draft by
// searching, sees live stock on the line, edits it, is stopped by a repeated
// PO number with a link to the order, and voids the draft with a reason. A
// role without the permission sees no button and is refused by the server.

/** A PO number no earlier run used, so a persistent stack never clashes. */
function freshPo(): string {
  return `E2E-${String(Date.now())}-${String(randomInt(1000, 9999))}`;
}

/** "USD 4,228.89" from "4228.89", as the page words an amount. */
function formatUsd(value: string): string {
  const [whole = "0", fraction = ""] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `USD ${grouped}.${fraction.padEnd(2, "0")}`;
}

/** Fills the new-order form the way a person does: by searching, not by typing a name. */
async function fillNewOrder(page: Page, po: string): Promise<void> {
  // The page loads lazily: the list stays on screen until the form is there.
  await expect(
    page.getByRole("heading", { level: 1, name: "New order" }),
  ).toBeVisible();
  const customer = page.getByRole("combobox", { name: /^Customer$/ });
  await customer.fill("C-0001");
  await page.getByRole("option").first().click();
  await page.getByRole("textbox", { name: /Customer PO number/ }).fill(po);
  await page.getByRole("combobox", { name: "Item, line 1" }).fill("I-0001");
  await page.keyboard.press("Enter");
  const quantity = page.getByRole("textbox", { name: "Quantity, line 1" });
  await expect(quantity).toBeFocused();
  await quantity.fill("2");
  // The PO sets the price: picking an item leaves it empty.
  await page
    .getByRole("textbox", { name: "Unit price, line 1" })
    .fill("857.00");
}

const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Save", exact: true });

/** Saves a new order and returns the number the server gave it. */
async function createOrder(page: Page, po: string): Promise<string> {
  await page.goto("/orders/new");
  await fillNewOrder(page, po);
  await saveButton(page).click();
  await expect(page).toHaveURL(/\/orders\/SO-\d{8}-\d{4}$/);
  return new URL(page.url()).pathname.split("/").pop() ?? "";
}

/** Voids the draft on the page, with a reason, as a person does. */
async function voidDraft(page: Page, orderNo: string): Promise<void> {
  await page.getByRole("button", { name: "Void", exact: true }).click();
  await page.getByRole("textbox", { name: /Reason/ }).fill("E2E clean-up");
  await holdDown(
    await holdButton(page.getByRole("dialog"), "Hold to void order"),
  );
  await expect(page.getByText(`Order ${orderNo} voided`)).toBeVisible();
  // The draft is no longer a form: the route opens the order's page, which says what became of it.
  await expect(
    page.getByText("Entered here and voided. It cannot be changed."),
  ).toBeVisible();
}

test.describe("New order and draft editing", () => {
  test("Support creates, edits and voids a draft, and a repeated PO number links to the order", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const po = freshPo();
    await signInAs(page, "SUPPORT");
    await page.goto("/orders");
    await expect(page.getByRole("link", { name: "New order" })).toBeVisible();
    await page.getByRole("link", { name: "New order" }).click();
    await expect(page).toHaveURL((url) => url.pathname === "/orders/new");

    await fillNewOrder(page, po);
    // The stock beside the line comes from the server, in the item's unit.
    await expect(page.getByText(/ available/).first()).toBeVisible();
    await saveButton(page).click();
    await expect(page).toHaveURL(/\/orders\/SO-\d{8}-\d{4}$/);
    const orderNo = new URL(page.url()).pathname.split("/").pop() ?? "";
    await expect(
      page.getByRole("heading", { name: `Sales order ${orderNo}` }),
    ).toBeVisible();
    await expect(
      page.getByText("Draft", { exact: true }).first(),
    ).toBeVisible();

    await test.step("edit the quantity and save again", async () => {
      const quantity = page.getByRole("textbox", { name: "Quantity, line 1" });
      await quantity.fill("3");
      await saveButton(page).click();
      await expect(page.getByText(`Order ${orderNo} saved`)).toBeVisible();
      // Right after a save the form may write, and then drop, a draft of itself for
      // under a second; a reload inside that time would bring it back with
      // the old version. A person does not reload that fast, so wait it out.
      await page.waitForTimeout(1_500);
      await expect
        .poll(() =>
          page.evaluate(() =>
            Object.keys(localStorage).filter((key) => key.includes(".order.")),
          ),
        )
        .toEqual([]);
      await page.reload();
      await expect(
        page.getByRole("textbox", { name: "Quantity, line 1" }),
      ).toHaveValue("3");
    });

    await test.step("a repeated PO number names the order and links to it", async () => {
      await page.goto("/orders/new");
      await fillNewOrder(page, po.toLowerCase());
      await saveButton(page).click();
      await expect(page.getByText("This order already exists")).toBeVisible();
      const link = page.getByRole("link", { name: `Open ${orderNo}` });
      await link.click();
      // The unsaved form asks before it is left, as it does for any link.
      await page.getByRole("button", { name: "Leave this page" }).click();
      await expect(page).toHaveURL(
        (url) => url.pathname === `/orders/${orderNo}`,
      );
    });

    await test.step("Warehouse reads the draft with prices hidden and cannot change it", async () => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      try {
        const other = await context.newPage();
        await signInAs(other, "WAREHOUSE");
        await other.goto(`/orders/${orderNo}`);
        // A reader gets the order page, not the form: its facts say it is a draft.
        await expect(
          other.getByRole("heading", { level: 1, name: orderNo }),
        ).toBeVisible();
        await expect(
          other.getByText(
            "Entered here as a draft. Only a role that may edit orders can change it.",
          ),
        ).toBeVisible();
        await expect(
          other.getByRole("table", { name: "Lines of the order" }),
        ).toBeVisible();
        await expect(other.getByText(/USD\s?[\d,]+\.\d{2}/)).toHaveCount(0);
        await expect(
          other.getByRole("button", { name: "Void", exact: true }),
        ).toHaveCount(0);
        await expect(other.getByRole("button", { name: "Save" })).toHaveCount(
          0,
        );
      } finally {
        await context.close();
      }
    });

    await test.step("Support voids it with a reason, and the PO number is free again", async () => {
      await voidDraft(page, orderNo);
      const again = await createOrder(page, po);
      expect(again).not.toBe(orderNo);
      await voidDraft(page, again);
    });
  });

  test("an order that was left before it was saved comes back, and can be saved", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/orders/new");
    await fillNewOrder(page, freshPo());
    const stock = page.getByText(/^[\d,]+ PCS available$/);
    await expect(stock).toBeVisible();

    await test.step("the question before leaving says that it stays as a draft", async () => {
      await page
        .getByRole("link", { name: "Orders", exact: true })
        .first()
        .click();
      const question = page.getByRole("dialog", {
        name: "Leave without saving?",
      });
      await expect(question).toContainText(
        "They stay as a draft on this device and come back when you open this form again.",
      );
      await question.getByRole("button", { name: "Leave this page" }).click();
      await expect(page).toHaveURL((url) => url.pathname === "/orders");
    });

    await test.step("it comes back with its stock, and Save stores it", async () => {
      await page.goto("/orders/new");
      await expect(page.getByText(/^Draft restored\./)).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Quantity, line 1" }),
      ).toHaveValue("2");
      await expect(stock).toBeVisible();
      await checkPage(page);
      await saveButton(page).click();
      await expect(page).toHaveURL(/\/orders\/SO-\d{8}-\d{4}$/);
    });
    await voidDraft(page, new URL(page.url()).pathname.split("/").pop() ?? "");
  });

  test("the note under a line's price shows what the customer last paid, as the server says", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    // The data is date-relative, so no date is asserted: the server names an
    // item this customer bought, and the page must show its price.
    const itemNos = Array.from(
      { length: 200 },
      (_, i) => `I-${String(i + 1).padStart(4, "0")}`,
    ).join(",");
    const answer = await page.request.get(
      apiUrl(`/master-data/customers/C-0001/last-prices?itemNos=${itemNos}`),
    );
    expect(answer.ok()).toBe(true);
    const body = (await answer.json()) as {
      data: { itemNo: string; price: { value: string | null } }[];
    };
    const bought = body.data.find((row) => row.price.value !== null);
    expect(bought, "C-0001 has a last price for some item").toBeDefined();
    const price = bought?.price.value ?? "";

    await page.goto("/orders/new");
    await expect(
      page.getByRole("heading", { level: 1, name: "New order" }),
    ).toBeVisible();
    await page.getByRole("combobox", { name: /^Customer$/ }).fill("C-0001");
    await page.getByRole("option").first().click();
    await page
      .getByRole("combobox", { name: "Item, line 1" })
      .fill(bought?.itemNo ?? "");
    await page.keyboard.press("Enter");
    await expect(
      page.getByText(`Last ${formatUsd(price)}`, { exact: true }),
    ).toBeVisible();
    // Context only: the price the PO sets is still the person's to type.
    await expect(
      page.getByRole("textbox", { name: "Unit price, line 1" }),
    ).toHaveValue("");
  });

  test("the draft page fits and passes the accessibility check", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signInAs(page, "SUPPORT");
    const orderNo = await createOrder(page, freshPo());
    await checkPage(page);
    await voidDraft(page, orderNo);
  });

  test("a possible match is chosen with the down arrow and Enter, and never by Enter on the typed text alone", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/orders/new");
    await expect(
      page.getByRole("heading", { level: 1, name: "New order" }),
    ).toBeVisible();
    const customer = page.getByRole("combobox", { name: /^Customer$/ });
    const possible = page.getByRole("option", {
      name: /Vellamar Network.*possible match/,
    });

    // A customer of the base data set, misspelt by one letter: the demo
    // storyline's customer is not in the data this suite runs on in CI.
    // At the speed of a typist: the arrow comes before the search has
    // answered, which is where a component test, that waits, never looked.
    await customer.click();
    await page.keyboard.type("Vellamor");
    await page.keyboard.press("ArrowDown");
    await expect(possible).toHaveAttribute("aria-selected", "true");
    // Seen and highlighted, not chosen: the box still holds what was typed.
    await expect(customer).toHaveValue("Vellamor");
    await page.keyboard.press("Enter");
    await expect(customer).toHaveValue(/^C-\d{4}\s+Vellamar Network/);

    // Enter on the typed text alone never chooses the look-alike.
    await customer.fill("Vellamor");
    await expect(possible).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(customer).toHaveValue("Vellamor");
  });

  test("Warehouse sees no New order button, and the server refuses its writes", async ({
    page,
  }) => {
    await signInAs(page, "WAREHOUSE");
    await page.goto("/orders");
    await expect(
      page.getByRole("link", { name: /^SO-\d{4}$/ }).first(),
    ).toBeVisible();
    await expectNoButton(page, "New order");
    await expect(page.getByRole("link", { name: "New order" })).toHaveCount(0);

    const create = {
      customerNo: "C-0001",
      externalDocumentNo: "E2E-REFUSED",
      orderDate: "2026-11-09",
      shipmentDate: null,
      prepaymentPercent: "100",
      lines: [{ itemNo: "I-0001", quantity: "1", unitPrice: "857.00" }],
    } satisfies CreateSalesOrderBody;
    const patch = {
      version: 1,
      externalDocumentNo: "E2E-REFUSED-2",
    } satisfies PatchSalesOrderBody;
    const voided = {
      version: 1,
      reason: "Not allowed",
    } satisfies VoidSalesOrderBody;
    await expectRefused("WAREHOUSE", "POST", "/orders", create);
    await expectRefused(
      "WAREHOUSE",
      "PATCH",
      "/orders/SO-20261109-0001",
      patch,
    );
    await expectRefused(
      "WAREHOUSE",
      "POST",
      "/orders/SO-20261109-0001/void",
      voided,
    );
    // The System admin configures the platform and never enters an order.
    await expectRefused("SYSTEM_ADMIN", "POST", "/orders", create);
  });

  test("N and Ctrl+K start a new order for Support and are absent for Warehouse", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/orders");
    await expect(page.getByRole("link", { name: "New order" })).toBeVisible();
    await page.keyboard.press("n");
    await expect(page).toHaveURL((url) => url.pathname === "/orders/new");

    await page.goto("/");
    await expect(page.locator("main")).toBeVisible();
    await page.keyboard.press("Control+K");
    await expect(
      page.getByRole("option", { name: "Start a new order" }),
    ).toBeVisible();
  });

  test("Warehouse does not get N or the Ctrl+K entry", async ({ page }) => {
    await signInAs(page, "WAREHOUSE");
    await page.goto("/orders");
    await expect(
      page.getByRole("link", { name: /^SO-\d{4}$/ }).first(),
    ).toBeVisible();
    await page.keyboard.press("n");
    await expect(page).toHaveURL((url) => url.pathname === "/orders");
    await page.goto("/");
    await expect(page.locator("main")).toBeVisible();
    await page.keyboard.press("Control+K");
    await expect(page.getByRole("group", { name: "Go to" })).toBeVisible();
    await expect(
      page.getByRole("option", { name: "Start a new order" }),
    ).toHaveCount(0);
  });
});

// P-114: Submit an order. These tests leave submitted orders behind, and a
// submitted order cannot be voided or changed by anyone until P-50, so every
// run uses a PO number no earlier run used (freshPo) and a stack that is
// started clean by CI keeps none of them. On a persistent stack the customer
// C-0001 simply gains open orders, which no other spec counts.
//
// These tests were written without being run: the builders had no browser or
// Docker. The first run, on a Docker build, is the first time they are seen.

/** Today on Singapore's calendar, as the form's date fields hold it. */
function todayInSingapore(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Singapore" });
}

/**
 * A submitted order made through the API, for a spec that only reads it. It is
 * created and submitted by Support, exactly as the page does, so the order is
 * the same one the page would have made.
 */
async function submittedOrderFor(po: string): Promise<string> {
  const create = {
    customerNo: "C-0001",
    externalDocumentNo: po,
    orderDate: todayInSingapore(),
    shipmentDate: null,
    prepaymentPercent: "100",
    lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "857.00" }],
  } satisfies CreateSalesOrderBody;
  const made = await callAs("SUPPORT", "POST", "/orders", create);
  expect(made.status, "the draft is created").toBe(201);
  const draft = salesOrderResponseSchema.parse(made.body).data;
  const body = { version: draft.version ?? 1 } satisfies SubmitSalesOrderBody;
  const sent = await callAs(
    "SUPPORT",
    "POST",
    `/orders/${draft.orderNo}/submit`,
    body,
  );
  expect(sent.status, "the draft is submitted").toBe(200);
  return draft.orderNo;
}

/**
 * Since area 2 took the handoff (prompt 019), a submitted order starts its
 * workflow at once, with the product manager's stock check. So the notice that
 * follows a submit names the team that holds it, and is drawn only then.
 */
const SUBMITTED_NOTICE = "Submitted. Held at Product manager";

/** Presses Submit order on the draft's form and returns the dialog it opens. */
async function askToSubmit(page: Page) {
  const submit = page.getByRole("button", {
    name: "Submit order",
    exact: true,
  });
  await expect(submit).toBeVisible();
  // Right after a save the bar still says "Saving." and a press only explains.
  await expect(submit).not.toHaveAttribute("aria-disabled", "true");
  await submit.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("Save pressed before a lookup answers", () => {
  test("a new order typed and saved with no pause is saved, not dropped", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const po = freshPo();
    await signInAs(page, "SUPPORT");
    await page.goto("/orders/new");
    await expect(
      page.getByRole("heading", { level: 1, name: "New order" }),
    ).toBeVisible();
    await page.getByRole("combobox", { name: /^Customer$/ }).fill("C-0001");
    await page.getByRole("option").first().click();
    await page.getByRole("textbox", { name: /Customer PO number/ }).fill(po);
    // The item search is held until Save has been pressed. Without that hold
    // the press would only meet the state under test if the five steps below
    // beat the real search, which a slow runner can lose.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/master-data/items*", async (route) => {
      await held;
      await route.continue();
    });
    try {
      // Unlike fillNewOrder, nothing here waits for the item to resolve: the
      // item is typed, Enter is pressed, and the quantity, the price and Save
      // follow at once.
      await page.getByRole("combobox", { name: "Item, line 1" }).fill("I-0001");
      await page.keyboard.press("Enter");
      await page.getByRole("textbox", { name: "Quantity, line 1" }).fill("2");
      await page
        .getByRole("textbox", { name: "Unit price, line 1" })
        .fill("857.00");
      await saveButton(page).click();
    } finally {
      release();
    }

    await expect(page).toHaveURL(/\/orders\/SO-\d{8}-\d{4}$/);
    const orderNo = new URL(page.url()).pathname.split("/").pop() ?? "";
    await expect(
      page.getByRole("heading", { name: `Sales order ${orderNo}` }),
    ).toBeVisible();
    // The form refuses a line with no item, and the item answer was held until
    // after the press, so reaching this page means the press was kept.
    await voidDraft(page, orderNo);
  });
});

test.describe("Submit an order", () => {
  test("Support submits a draft, the page says it is submitted and the product manager has it next, and nothing can change it", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const po = freshPo();
    await signInAs(page, "SUPPORT");
    const orderNo = await createOrder(page, po);
    // A clean saved draft: Submit order is the button to press.
    const dialog = await askToSubmit(page);
    await expect(
      dialog.getByRole("heading", { name: `Submit order ${orderNo}?` }),
    ).toBeVisible();
    await expect(dialog.getByText(/You cannot undo this/)).toBeVisible();
    // Enter must never submit by habit: focus starts on the safe button.
    await expect(
      dialog.getByRole("button", { name: "Keep editing" }),
    ).toBeFocused();

    await test.step("confirming ends with a short toast that has no Undo, and the notice holds focus", async () => {
      await dialog.getByRole("button", { name: "Submit order" }).click();
      await expect(page.getByText(`Order ${orderNo} submitted`)).toBeVisible();
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
      const notice = page.getByRole("region", { name: SUBMITTED_NOTICE });
      await expect(notice).toBeVisible();
      await expect(notice).toBeFocused();
      await expect(notice).toContainText("It is not approved.");
      await expect(
        page.getByRole("heading", { level: 1, name: orderNo }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Submitted\./ }),
      ).toBeVisible();
      // The status card says where area 2's workflow has it, and who holds it.
      // It is found by what it holds, so no other match on the page can pass for it.
      const card = page.locator("dl", { has: page.getByText("Current Stage") });
      await expect(card.getByText("Fields confirmed")).toBeVisible();
      await expect(
        card.getByText("Product manager", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("table", { name: "Lines of the order" }),
      ).toBeVisible();
    });

    await test.step("nothing on the page can change it", async () => {
      for (const name of ["Save", "Void", "Submit order"]) {
        await expect(
          page.getByRole("button", { name, exact: true }),
        ).toHaveCount(0);
      }
    });

    await test.step("a reload keeps the page, without the notice that only follows a submit", async () => {
      await page.reload();
      await expect(
        page.getByRole("heading", { level: 1, name: orderNo }),
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: SUBMITTED_NOTICE }),
      ).toHaveCount(0);
    });

    await test.step("the product manager has the stock check for it", async () => {
      const tasks = await callAs(
        "PRODUCT_MANAGER",
        "GET",
        "/workflows/tasks?kind=CHECK_STOCK&pageSize=200",
      );
      expect(tasks.status).toBe(200);
      const rows = (tasks.body as { data: { orderNo: string | null }[] }).data;
      expect(rows.map((row) => row.orderNo)).toContain(orderNo);
    });

    await test.step("the orders list shows its stage and who holds it, and its side panel says the same", async () => {
      await page.goto(`/orders?q=${orderNo}`);
      const row = page.getByRole("row", { name: new RegExp(orderNo) });
      await expect(row).toBeVisible();
      await expect(row.getByText("Fields confirmed")).toBeVisible();
      await expect(row.getByText("Held at Product manager")).toBeVisible();
      // The tracker does not know it, so its documents are not read, not clear.
      await expect(
        row.getByLabel("The tracker has not answered for this order yet."),
      ).toBeVisible();
      await expect(row.getByText("No issues")).toHaveCount(0);
      // The customer's cell opens the side panel, as the orders spec does.
      await row.getByRole("cell").nth(2).click();
      const peek = page.getByRole("dialog");
      await expect(peek.getByText(orderNo)).toBeVisible();
      await expect(peek).toHaveAccessibleDescription(
        "Waiting on Product manager",
      );
      await expect(
        peek.getByText("Fields confirmed", { exact: true }),
      ).toBeVisible();
      // The tracker follows only the demo orders: these steps are the workflow's own.
      await expect(peek.getByRole("tab")).toHaveCount(9);
      await expect(
        peek.getByRole("tab", { selected: true }),
      ).toHaveAccessibleName("Step 2 of 9: Stock checked, Now");
      await page.keyboard.press("Escape");
      await expect(peek).toHaveCount(0);
    });

    await test.step("the server refuses a second submit, saying it is already submitted", async () => {
      const again = await callAs(
        "SUPPORT",
        "POST",
        `/orders/${orderNo}/submit`,
        {
          version: 2,
        } satisfies SubmitSalesOrderBody,
      );
      expect(again.status).toBe(409);
      const envelope = errorEnvelopeSchema.parse(again.body);
      expect(envelope.error.code).toBe("CONFLICT");
      expect(envelope.error.message).toContain("is already submitted");
    });

    await test.step("the same PO number is a repeat, and the notice says what can be done", async () => {
      await page.goto("/orders/new");
      await fillNewOrder(page, po);
      await saveButton(page).click();
      await expect(page.getByText("This order already exists")).toBeVisible();
      // The notice reads the order it names: submitted, so it may take the PO as
      // its next PO version, and this role may say that it does.
      await expect(
        page.getByText(
          new RegExp(`${orderNo} is submitted: order date .*PO version 1`),
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: `Open ${orderNo}` }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: `This PO revises ${orderNo}` })
        .click();
      // The same dates, quantities and prices as the order holds: nothing to confirm.
      await expect(
        page.getByRole("region", { name: "This PO matches PO version 1" }),
      ).toBeVisible();
      await expect(
        page.getByText(/so there is nothing to confirm/),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Confirm PO version/ }),
      ).toHaveCount(0);
    });
  });

  test("Keep editing sends nothing, and the draft stays a draft with its button back in focus", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signInAs(page, "SUPPORT");
    const orderNo = await createOrder(page, freshPo());
    const dialog = await askToSubmit(page);
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Submit order", exact: true }),
    ).toBeFocused();
    await expect(
      page.getByRole("heading", { name: `Sales order ${orderNo}` }),
    ).toBeVisible();
    await voidDraft(page, orderNo);
  });

  test("a Product Manager is offered Submit order on a draft too", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signInAs(page, "PRODUCT_MANAGER");
    const orderNo = await createOrder(page, freshPo());
    await expect(
      page.getByRole("button", { name: "Submit order", exact: true }),
    ).toBeVisible();
    await voidDraft(page, orderNo);
  });

  test("Warehouse reads a submitted order with its prices hidden and cannot submit one", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const orderNo = await submittedOrderFor(freshPo());
    await signInAs(page, "WAREHOUSE");
    await page.goto(`/orders/${orderNo}`);
    await expect(
      page.getByRole("heading", { level: 1, name: orderNo }),
    ).toBeVisible();
    // Warehouse did not submit it, so no notice follows; the status card says
    // who holds it. Who reads what a mistake means is the notice's unit test.
    await expect(
      page.getByRole("region", { name: /^Submitted\./ }),
    ).toHaveCount(0);
    const card = page.locator("dl", { has: page.getByText("Current Stage") });
    await expect(
      card.getByText("Product manager", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("table", { name: "Lines of the order" }),
    ).toBeVisible();
    await expect(page.getByText(/USD\s?[\d,]+\.\d{2}/)).toHaveCount(0);
    for (const name of ["Save", "Void", "Submit order"]) {
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
        0,
      );
    }
    await expectRefused("WAREHOUSE", "POST", `/orders/${orderNo}/submit`, {
      version: 2,
    } satisfies SubmitSalesOrderBody);
  });

  test("the open dialog and the submitted page fit and pass the accessibility check", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await signInAs(page, "SUPPORT");
    const orderNo = await createOrder(page, freshPo());
    const dialog = await askToSubmit(page);
    await checkPage(page);
    await dialog.getByRole("button", { name: "Submit order" }).click();
    await expect(
      page.getByRole("region", { name: SUBMITTED_NOTICE }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: orderNo }),
    ).toBeVisible();
    await checkPage(page);
  });
});

// P-89: PO versions. These tests leave submitted orders with two PO versions
// behind them, and nothing can cancel or void a submitted order until P-50, so
// every run uses a PO number no earlier run used (freshPo). On a persistent stack
// the customer C-0001 simply gains open orders, which no other spec counts.
//
// Like the P-114 tests, these were written without being run: the builders had no
// browser or Docker. The first run, on a Docker build, is the first time they are
// seen, and the first things to look at are the focus steps and the 390 px fit.

/** A day this many days after today in Singapore, as a date field holds it. */
function daysAhead(days: number): string {
  const day = new Date(`${todayInSingapore()}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Creates and submits an order through the API, as Support, and returns its number. */
async function submitThroughApi(create: CreateSalesOrderBody): Promise<string> {
  const made = await callAs("SUPPORT", "POST", "/orders", create);
  expect(made.status, "the draft is created").toBe(201);
  const draft = salesOrderResponseSchema.parse(made.body).data;
  const sent = await callAs(
    "SUPPORT",
    "POST",
    `/orders/${draft.orderNo}/submit`,
    { version: draft.version ?? 1 } satisfies SubmitSalesOrderBody,
  );
  expect(sent.status, "the draft is submitted").toBe(200);
  return draft.orderNo;
}

/**
 * A submitted order whose prepayment and shipment date differ from what the New
 * order form starts with, so that a re-sent PO shows header differences.
 */
function submittedOrderWithTerms(po: string): Promise<string> {
  return submitThroughApi({
    customerNo: "C-0001",
    externalDocumentNo: po,
    orderDate: todayInSingapore(),
    shipmentDate: daysAhead(30),
    prepaymentPercent: "30",
    lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "857.00" }],
  });
}

/** Confirms a revised PO through the API, as Support, and returns the status. */
async function reviseThroughApi(
  orderNo: string,
  body: CreateSalesOrderBody,
  expectedPoVersionNo = 1,
): Promise<number> {
  const sent = await callAs(
    "SUPPORT",
    "POST",
    `/orders/${orderNo}/po-versions`,
    {
      ...body,
      confirmed: true,
      expectedPoVersionNo,
    } satisfies ConfirmPoVersionBody,
  );
  return sent.status;
}

/**
 * At 390 by 844, the page's main panel does not scroll sideways and the table of
 * differences, whatever its width, scrolls inside its own region: scrolling that
 * region to its end moves the region and nothing else. `checkPage` measures only
 * the document, and the shell scrolls inside `main`, so `main` is measured here.
 * (Written without a browser run: the first run on a Docker build is its test.)
 */
async function expectDifferencesContained(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  const region = page.getByRole("region", { name: "Differences by line" });
  await expect(region).toBeVisible();
  const main = page.locator("main");
  const fit = () =>
    main.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  const before = await fit();
  expect(before.scroll, "main does not scroll sideways").toBeLessThanOrEqual(
    before.client,
  );
  const inside = await region.evaluate((el) => {
    const table = el.querySelector("table");
    return {
      overflowX: getComputedStyle(el).overflowX,
      tableWidth: table?.getBoundingClientRect().width ?? 0,
      regionWidth: el.clientWidth,
    };
  });
  expect(["auto", "scroll"], "the region holds the overflow").toContain(
    inside.overflowX,
  );
  expect(inside.tableWidth).toBeGreaterThan(0);
  if (inside.tableWidth > inside.regionWidth) {
    // The table is wider than the region: it scrolls there, and main stays put.
    await region.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    expect(await region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    const after = await fit();
    expect(after.scroll).toBeLessThanOrEqual(after.client);
    expect(await main.evaluate((el) => el.scrollLeft)).toBe(0);
  }
}

const versionsTab = (page: Page) =>
  page.getByRole("tabpanel", { name: "Versions" });

test.describe("PO versions", () => {
  test("Support re-sends a submitted order's PO, confirms it as PO version 2, and sees both versions with the difference", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const po = freshPo();
    const orderNo = await submittedOrderWithTerms(po);
    await signInAs(page, "SUPPORT");
    await page.goto("/orders/new");
    // The same customer and PO number, with quantity 3 where the order has 2.
    await fillNewOrder(page, po);
    await page.getByRole("textbox", { name: "Quantity, line 1" }).fill("3");
    await saveButton(page).click();
    await expect(page.getByText("This order already exists")).toBeVisible();
    await page
      .getByRole("button", { name: `This PO revises ${orderNo}` })
      .click();

    const panel = page.getByRole("region", {
      name: `Add this PO as PO version 2 of ${orderNo}`,
    });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();
    // The header first: the form starts with 100% and no shipment date.
    const header = panel.locator("dl").first();
    await expect(header.getByText("Prepayment")).toBeVisible();
    await expect(header.getByText("30.00% to 100.00%")).toBeVisible();
    await expect(header.getByText(/to Not set/)).toBeVisible();
    // The line: quantity 2 to 3.
    await expect(panel.getByRole("cell", { name: /2 to 3/ })).toBeVisible();
    // One primary button, and the form's own bar is not drawn.
    await expect(saveButton(page)).toHaveCount(0);

    await test.step("keeping the order's dates and prepayment puts them back in the form", async () => {
      await panel
        .getByRole("button", { name: "Keep the order's dates and prepayment" })
        .click();
      await expect(
        panel.getByText("Now using the order's dates and prepayment."),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: /Prepayment/ }),
      ).toHaveValue("30.00");
      await expect(header.locator("dt")).toHaveText(["Total"]);
      await expect(
        panel.getByText(
          "Same as before: Order date, Shipment date, Prepayment, Currency",
        ),
      ).toBeVisible();
    });

    await test.step("Confirm ends on the Versions tab with a toast, and focus on its heading", async () => {
      await panel.getByRole("button", { name: "Confirm PO version 2" }).click();
      await expect(
        page.getByText(`PO version 2 saved on ${orderNo}`),
      ).toBeVisible();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/orders/${orderNo}` &&
          url.searchParams.get("tab") === "versions",
      );
      await expect(
        versionsTab(page).getByRole("heading", { name: "PO versions" }),
      ).toBeFocused();
      const rows = versionsTab(page)
        .getByRole("list", { name: "PO versions, newest first" })
        .getByRole("listitem");
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText("PO version 2");
      await expect(rows.nth(0)).toContainText("Current");
      await expect(rows.nth(1)).toContainText("PO version 1");
      await expect(rows.nth(1)).toContainText("Superseded");
      await expect(rows.nth(1)).toContainText("Draft started");
      // The comparison of 1 and 2 shows the quantity. A team holds the order,
      // so the tab does not say that nobody was told: the revised PO sent it
      // back to the product manager's stock check.
      await expect(
        versionsTab(page).getByRole("cell", { name: /2 to 3/ }),
      ).toBeVisible();
      await expect(
        versionsTab(page).getByText(/Nobody was told about PO version 2/),
      ).toHaveCount(0);
      const card = page.locator("dl", { has: page.getByText("Current Stage") });
      await expect(card.getByText("Fields confirmed")).toBeVisible();
      await expect(
        card.getByText("Product manager", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", {
          name: "PO version 2. Open the Versions tab.",
        }),
      ).toBeVisible();
    });

    await test.step("a reload keeps it and does not take focus again", async () => {
      await page.reload();
      const heading = versionsTab(page).getByRole("heading", {
        name: "PO versions",
      });
      await expect(heading).toBeVisible();
      await expect(heading).not.toBeFocused();
      await expect(
        versionsTab(page).getByRole("listitem").first(),
      ).toContainText("PO version 2");
    });

    await test.step("a second confirmation with the old number is refused, naming the number the order is at", async () => {
      const again = await callAs(
        "SUPPORT",
        "POST",
        `/orders/${orderNo}/po-versions`,
        {
          customerNo: "C-0001",
          externalDocumentNo: po,
          orderDate: todayInSingapore(),
          shipmentDate: null,
          prepaymentPercent: "100",
          lines: [{ itemNo: "I-0001", quantity: "4", unitPrice: "857.00" }],
          confirmed: true,
          expectedPoVersionNo: 1,
        } satisfies ConfirmPoVersionBody,
      );
      expect(again.status).toBe(409);
      const envelope = errorEnvelopeSchema.parse(again.body);
      expect(envelope.error.details).toContainEqual({
        path: "currentPoVersionNo",
        message: "2",
      });
    });

    await test.step("the same PO sent as a new order is still refused, naming the order", async () => {
      const resent = await callAs("SUPPORT", "POST", "/orders", {
        customerNo: "C-0001",
        externalDocumentNo: po,
        orderDate: todayInSingapore(),
        shipmentDate: null,
        prepaymentPercent: "100",
        lines: [{ itemNo: "I-0001", quantity: "2", unitPrice: "857.00" }],
      } satisfies CreateSalesOrderBody);
      expect(resent.status).toBe(409);
      const envelope = errorEnvelopeSchema.parse(resent.body);
      expect(existingOrderOf(envelope.error.details)).toBe(orderNo);
    });
  });

  test("Warehouse reads the versions with prices masked and has no way to add one", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const po = freshPo();
    const orderNo = await submittedOrderFor(po);
    // An order that has never been revised: its tab says so to everybody.
    const single = await submittedOrderFor(freshPo());
    const revised = {
      customerNo: "C-0001",
      externalDocumentNo: po,
      orderDate: todayInSingapore(),
      shipmentDate: null,
      prepaymentPercent: "100",
      lines: [{ itemNo: "I-0001", quantity: "3", unitPrice: "857.00" }],
    } satisfies CreateSalesOrderBody;
    expect(await reviseThroughApi(orderNo, revised)).toBe(201);
    await signInAs(page, "WAREHOUSE");
    await page.goto(`/orders/${orderNo}?tab=versions`);
    await expect(
      versionsTab(page).getByRole("heading", { name: "PO versions" }),
    ).toBeVisible();
    await expect(versionsTab(page).getByRole("listitem").first()).toContainText(
      "PO version 2",
    );
    await expect(
      versionsTab(page).getByText("Prices are not compared for your role."),
    ).toBeVisible();
    await expect(page.getByText(/USD\s?[\d,]+\.\d{2}/)).toHaveCount(0);
    // A revised PO is entered from this tab, and in New order when it comes as
    // a repeated PO number. Warehouse has no way to either.
    const enter = { name: "Enter a revised PO" };
    await expect(page.getByRole("link", enter)).toHaveCount(0);
    await page.goto("/orders");
    await expect(
      page.getByRole("heading", { level: 1, name: "Orders" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "New order" })).toHaveCount(0);
    await page.goto(`/orders/${single}?tab=versions`);
    await expect(
      versionsTab(page).getByText("Only PO version 1 exists."),
    ).toBeVisible();
    await expect(page.getByRole("link", enter)).toHaveCount(0);
    // The same page leads Support to it, and their Orders list has New order.
    const context = await browser.newContext({ reducedMotion: "reduce" });
    try {
      const support = await context.newPage();
      await signInAs(support, "SUPPORT");
      await support.goto(`/orders/${single}?tab=versions`);
      await expect(
        versionsTab(support).getByText("Only PO version 1 exists."),
      ).toBeVisible();
      await expect(
        versionsTab(support).getByRole("link", enter),
      ).toHaveAttribute("href", `/orders/${single}/revised-po`);
      await support.goto("/orders");
      await expect(
        support.getByRole("link", { name: "New order" }),
      ).toBeVisible();
    } finally {
      await context.close();
    }
    await expectRefused("WAREHOUSE", "POST", `/orders/${orderNo}/po-versions`, {
      ...revised,
      confirmed: true,
      expectedPoVersionNo: 2,
    } satisfies ConfirmPoVersionBody);
    await expectRefused(
      "WAREHOUSE",
      "POST",
      `/orders/${orderNo}/po-versions/preview`,
      revised,
    );
  });

  test("a draft's Versions tab says it has no PO versions", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    await signInAs(page, "SUPPORT");
    const orderNo = await createOrder(page, freshPo());
    const context = await browser.newContext({ reducedMotion: "reduce" });
    try {
      const other = await context.newPage();
      await signInAs(other, "WAREHOUSE");
      await other.goto(`/orders/${orderNo}?tab=versions`);
      await expect(
        other.getByText(
          "A draft has no PO versions yet. It becomes PO version 1 when you submit it.",
        ),
      ).toBeVisible();
    } finally {
      await context.close();
    }
    await voidDraft(page, orderNo);
  });

  test("the open panel and the Versions tab fit and pass the accessibility check", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    // Twelve lines are stored. The form below sends one of them again, so the
    // panel's table lists it as changed and the other eleven as removed:
    // twelve rows, which the table of differences must hold at 390 px.
    const lines = Array.from({ length: 12 }, (_, i) => ({
      itemNo: `I-${String(i + 1).padStart(4, "0")}`,
      quantity: "2",
      unitPrice: "857.00",
    }));
    const po = freshPo();
    const create = {
      customerNo: "C-0001",
      externalDocumentNo: po,
      orderDate: todayInSingapore(),
      shipmentDate: null,
      prepaymentPercent: "100",
      lines,
    } satisfies CreateSalesOrderBody;
    const orderNo = await submitThroughApi(create);
    await signInAs(page, "SUPPORT");
    const wide = page.viewportSize();

    await test.step("the open panel", async () => {
      // The form sends one line again, with quantity 3, so the order's other lines come out removed.
      await page.goto("/orders/new");
      await fillNewOrder(page, po);
      await page.getByRole("textbox", { name: "Quantity, line 1" }).fill("3");
      await saveButton(page).click();
      await page
        .getByRole("button", { name: `This PO revises ${orderNo}` })
        .click();
      await expect(
        page.getByRole("region", {
          name: `Add this PO as PO version 2 of ${orderNo}`,
        }),
      ).toBeVisible();
      await expectDifferencesContained(page);
      await checkPage(page);
    });

    await test.step("the Versions tab of an order with twelve lines", async () => {
      expect(
        await reviseThroughApi(orderNo, {
          ...create,
          lines: lines.map((line) => ({ ...line, quantity: "3" })),
        }),
      ).toBe(201);
      await page.goto(`/orders/${orderNo}?tab=versions`);
      await expect(versionsTab(page).getByRole("table")).toBeVisible();
      await expectDifferencesContained(page);
      await checkPage(page);
    });
    if (wide) await page.setViewportSize(wide);
  });
});
