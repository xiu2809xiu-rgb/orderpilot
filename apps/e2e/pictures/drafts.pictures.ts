import { discardIfOpen, startDraft } from "../src/drafts.js";
import { expect, signInAs } from "../src/index.js";
import { deleteMail, mailWithSubject } from "../src/mail.js";
import { test } from "../src/picture.js";

// The messages of an order (P-87) as Support, through the states a person
// meets: the tab, the dialog, an AI draft, the editor, the question before it
// is sent and the sent card.

for (const { size, viewport } of [
  { size: "1440", viewport: { width: 1440, height: 1300 } },
  { size: "390", viewport: { width: 390, height: 1600 } },
]) {
  test.describe(size, () => {
    test.use({ viewport });

    let draftId: string | null = null;
    const subject = `Your order: a picture ${size}`;
    test.afterEach(async () => {
      if (draftId) await discardIfOpen(draftId);
      const sent = await mailWithSubject(subject);
      await deleteMail(sent.map((message) => message.id));
    });

    test("the messages of an order short of stock", async ({
      page,
      picture,
    }) => {
      await signInAs(page, "SUPPORT");
      await page.goto("/orders?source=sample&stock=waiting");
      const orderNo = (
        await page
          .getByRole("link", { name: /^SO-\d{4}$/ })
          .first()
          .innerText()
      ).trim();
      await page.goto(`/orders/${orderNo}?tab=messages`);
      await expect(
        page.getByRole("button", {
          name: "Ask the customer for a revised PO",
        }),
      ).toBeVisible();
      await picture(`drafts-7-short-${size}`);
    });

    test("the messages of an order", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT");
      // A later order than the specs use, so the tab is likely still empty.
      await page.goto("/orders?source=sample");
      const orderNo = (
        await page
          .getByRole("link", { name: /^SO-\d{4}$/ })
          .nth(1)
          .innerText()
      ).trim();
      await page.goto(`/orders/${orderNo}?tab=messages`);
      await expect(
        page.getByRole("button", { name: "New message" }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: "Messages" }),
      ).toBeInViewport();
      await picture(`drafts-1-tab-${size}`);

      await page.getByRole("button", { name: "New message" }).click();
      await expect(
        page.getByRole("dialog", { name: "New message" }),
      ).toBeVisible();
      await picture(`drafts-2-new-${size}`);
      await page.keyboard.press("Escape");

      draftId = await startDraft(page, "Draft with AI");
      const card = page.getByRole("article").first();
      await expect(card.getByRole("heading")).toBeFocused();
      await picture(`drafts-3-ai-draft-${size}`);

      await card.getByRole("button", { name: "Edit" }).click();
      await card.getByLabel("Subject").fill(subject);
      await picture(`drafts-4-editor-${size}`);
      await card.getByRole("button", { name: "Save" }).click();
      await expect(card.getByText(subject)).toBeVisible();

      await card.getByRole("button", { name: "Send" }).click();
      const dialog = page.getByRole("dialog", { name: "Send this message?" });
      await expect(dialog).toBeVisible();
      await picture(`drafts-5-send-${size}`);
      await dialog.getByRole("button", { name: "Send" }).click();
      await expect(card.getByText(/Sent by /)).toBeVisible();
      await picture(`drafts-6-sent-${size}`);
    });
  });
}
