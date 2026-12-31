import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { discardIfOpen, startDraft } from "../src/drafts.js";
import {
  expect,
  expectNoAxeFaults,
  expectRefused,
  signInAs,
  test,
} from "../src/index.js";
import { deleteMail, mailWithSubject, plainText } from "../src/mail.js";

// P-87 step 3, the messages of an order: Support has the Mock AI draft one,
// changes it and sends it, and Mailpit holds it exactly once. Warehouse has no
// tab and the server refuses its direct calls.

/** The first order of the synthetic set, whatever else the stack holds. */
async function sampleOrder(page: Page): Promise<string> {
  await page.goto("/orders?source=sample");
  const first = page.getByRole("link", { name: /^SO-\d{4}$/ }).first();
  return (await first.innerText()).trim();
}

/** WCAG 2.2 AA of one part of the page, in the light theme and in the dark. */
async function expectAccessible(page: Page, selector: string): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // The page follows its device a moment later, and has its new colours in
    // the frame after that.
    await expect(page.locator("html")).toHaveCSS("color-scheme", scheme);
    await page.evaluate(
      () =>
        new Promise((drawn) => {
          requestAnimationFrame(() => requestAnimationFrame(drawn));
        }),
    );
    await expectNoAxeFaults(page, selector);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test.describe("Messages to the customer", () => {
  let draftId: string | null = null;
  let mail: string[] = [];

  test.afterEach(async () => {
    if (draftId) await discardIfOpen(draftId);
    await deleteMail(mail);
    draftId = null;
    mail = [];
  });

  test("a message drafted by the mock is changed, confirmed and sent to Mailpit once", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    const orderNo = await sampleOrder(page);
    await page.goto(`/orders/${orderNo}?tab=messages`);
    await expect(
      page.getByRole("heading", { name: "Messages to the customer" }),
    ).toBeVisible();

    draftId = await startDraft(page, "Draft with AI");
    // Newest first: the one just made leads the list.
    const card = page.getByRole("article").first();
    for (const badge of ["AI draft", "Mock AI", "Requires approval"]) {
      await expect(card.getByText(badge, { exact: true })).toBeVisible();
    }
    // It says where the order stands to a customer, in whole sentences.
    await expect(card).toContainText(/(Your order|We have|We are) .+\./);
    await expect(card).not.toContainText(/\d{4}-\d{2}-\d{2}/);
    await expectAccessible(page, "article");

    const subject = `Browser test message ${randomUUID()}`;
    await card.getByRole("button", { name: "Edit" }).click();
    await card.getByLabel("Subject").fill(subject);
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByText(subject)).toBeVisible();
    expect(await mailWithSubject(subject)).toEqual([]);

    await card.getByRole("button", { name: "Send" }).click();
    const dialog = page.getByRole("dialog", { name: "Send this message?" });
    await expect(dialog).toContainText(
      "This exact text goes to the Mailpit test inbox. No customer receives it.",
    );
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expect(dialog.getByText(subject)).toBeVisible();
    const to = await dialog.getByRole("definition").first().innerText();
    const shown = await dialog
      .getByRole("region", { name: "The message to be sent" })
      .locator("p")
      .textContent();
    await expectAccessible(page, "[role=dialog]");
    await dialog.getByRole("button", { name: "Send" }).click();

    await expect(card.getByText(/Sent by /)).toBeVisible();
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(card.getByRole("heading")).toBeFocused();

    const arrived = await mailWithSubject(subject);
    mail = arrived.map((message) => message.id);
    expect(arrived).toHaveLength(1);
    expect(arrived[0]?.to).toEqual([to.trim()]);
    expect(arrived[0]?.text).toBe(plainText(shown ?? ""));
  });

  test("Warehouse has no Messages tab, and its direct calls are refused and audited", async ({
    page,
  }) => {
    await signInAs(page, "WAREHOUSE");
    const orderNo = await sampleOrder(page);
    await page.goto(`/orders/${orderNo}?tab=messages`);
    await expect(page.getByRole("tab", { name: /^Lines/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("tab", { name: "Messages" })).toHaveCount(0);

    const refused = [
      {
        route: "POST /api/v1/drafts",
        traceId: await expectRefused("WAREHOUSE", "POST", "/drafts", {
          kind: "CUSTOMER_ORDER_UPDATE",
          mode: "blank",
          subjectType: "ORDER",
          subjectNo: orderNo,
        }),
      },
      {
        route: "POST /api/v1/drafts/:id/send",
        traceId: await expectRefused(
          "WAREHOUSE",
          "POST",
          `/drafts/${randomUUID()}/send`,
          { version: 1 },
        ),
      },
    ];

    await signInAs(page, "SYSTEM_ADMIN");
    for (const { route, traceId } of refused) {
      // A refusal's record is its route pattern, and the trace id proves the
      // newest row is this call's.
      const view = new URLSearchParams({
        entity: "ApiRoute",
        id: route,
        role: "WAREHOUSE",
        refusals: "1",
      });
      await page.goto(`/audit?${view.toString()}`);
      await page
        .getByRole("button", { name: /^Details of event/ })
        .first()
        .click();
      const details = page.getByRole("dialog");
      await expect(details).toContainText(traceId);
      await expect(details).toContainText("auth.permission.refused");
    }
  });
});
