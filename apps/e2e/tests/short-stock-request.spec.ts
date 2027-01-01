import { chooseWriter, discardIfOpen, storeRequest } from "../src/drafts.js";
import {
  expect,
  expectNoAxeFaultsInBothThemes,
  holdShortOrder,
  revisePo,
  signInAs,
  test,
} from "../src/index.js";
import { deleteMail, mailWithSubject, plainText } from "../src/mail.js";

// P-90, a PO that asks for more than there is: Support goes from their task to
// the message for the customer, whose figures the app has worked out, reads it
// and sends it. That finishes the task, and the order goes on waiting for the
// revised PO.

test.describe("Asking for a revised PO", () => {
  let draftId: string | null = null;
  let mail: string[] = [];

  test.afterEach(async () => {
    if (draftId) await discardIfOpen(draftId);
    await deleteMail(mail);
    draftId = null;
    mail = [];
  });

  test("Support's task opens the message, and sending it finishes the task", async ({
    page,
  }) => {
    const order = await holdShortOrder();
    const { orderNo } = order;
    const available = Number(order.shortage?.availableStock).toLocaleString(
      "en-SG",
    );
    await signInAs(page, "SUPPORT");
    await page.goto("/workflows");
    const task = page.getByRole("listitem").filter({ hasText: orderNo });
    await task.getByRole("link", { name: "Ask for a revised PO" }).click();

    // One question is left, and the address is again the one of the tab.
    const question = page.getByRole("dialog", { name: "Ask for a revised PO" });
    await expect(
      question.getByRole("button", { name: "Draft with AI" }),
    ).toBeFocused();
    await expect(page).toHaveURL(
      new URL(`/orders/${orderNo}?tab=messages`, page.url()).href,
    );
    await expectNoAxeFaultsInBothThemes(page, "[role=dialog]");
    draftId = await chooseWriter(page, "Ask for a revised PO", "Draft with AI");

    // The item stands on two lines of the order and once in the message, with
    // the quantity of both and all that there is of it.
    const card = page.getByRole("article").first();
    await expect(card).toContainText(
      `(I-0001): you ordered 99,999, we can supply ${available}`,
    );
    await expect(card).toContainText(
      "Please send us a revised PO with these quantities, under the same PO number and at the same prices.",
    );
    await expect(card.getByText(/you ordered/)).toHaveCount(1);
    await expectNoAxeFaultsInBothThemes(page, "article");

    const subject = `Please revise your order ${order.externalDocumentNo}`;
    await expect(card.getByText(subject)).toBeVisible();
    await card.getByRole("button", { name: "Send" }).click();
    const last = page.getByRole("dialog", { name: "Send this message?" });
    await expect(last).toContainText("Sending it also finishes your task.");
    await expectNoAxeFaultsInBothThemes(page, "[role=dialog]");
    const shown = await last
      .getByRole("region", { name: "The message to be sent" })
      .locator("p")
      .textContent();
    await last.getByRole("button", { name: "Send" }).click();

    await expect(card.getByText(/Sent by /)).toBeVisible();
    await expect(
      page.getByText("Your task is done too. The order stays on hold.", {
        exact: true,
      }),
    ).toBeVisible();
    // The page itself says why the order waits, and where the revised PO goes.
    await expect(
      page.getByText(
        / short on .+\. On hold until the customer sends a revised PO\.$/,
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Enter a revised PO" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Ask for a revised PO" }),
    ).toHaveCount(0);

    const arrived = await mailWithSubject(subject);
    mail = arrived.map((message) => message.id);
    expect(arrived).toHaveLength(1);
    expect(arrived[0]?.text).toBe(plainText(shown ?? ""));

    await page.goto("/workflows");
    await expect(
      page.getByRole("heading", { level: 1, name: "My tasks" }),
    ).toBeVisible();
    await expect(
      task.getByRole("link", { name: "Ask for a revised PO" }),
    ).toHaveCount(0);
  });

  test("an open request says what its quantities are once the PO has been revised", async ({
    page,
  }) => {
    const { orderNo, externalDocumentNo } = await holdShortOrder();
    draftId = await storeRequest(orderNo);
    await signInAs(page, "SUPPORT");
    await page.goto(`/orders/${orderNo}?tab=messages`);
    const card = page.getByRole("article").first();
    await expect(card).toContainText("(I-0001): you ordered 99,999, we can");
    const old = "The quantities in this request are not today's.";
    await expect(card.getByText(old)).toHaveCount(0);

    // Still more than there is, so the customer has to be asked again.
    await revisePo(orderNo, externalDocumentNo, "5000");
    await page.reload();
    await expect(card.getByText(old)).toBeVisible();
    await expect(card).toContainText("(I-0001): you ordered 5,000, we can");
    await expectNoAxeFaultsInBothThemes(page, "article");
    await card.getByRole("button", { name: "Send" }).click();
    const last = page.getByRole("dialog", { name: "Send this message?" });
    await expect(last.getByText(old)).toBeVisible();
    await expectNoAxeFaultsInBothThemes(page, "[role=dialog]");
  });
});
