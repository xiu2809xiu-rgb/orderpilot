import type { Page } from "@playwright/test";
import {
  changeDraft,
  checkPage,
  expect,
  signInAs,
  storeNewDraft,
  submitNewOrder,
  test,
  untilQuiet,
} from "../src/index.js";

// P-15 step 2, ADR 0111: what one person does reaches the open pages of the
// others by itself. A list and a count show it within seconds. A page about one
// record never changes under somebody who is reading or typing: it says that
// there is something newer, and shows it when it is asked to.

const noticeOn = (page: Page) => page.getByTestId("page-changed");

const quantityOn = (page: Page) =>
  page.getByRole("textbox", { name: "Quantity, line 1" });

/** Support has a draft open with 2 pieces on its line, and its live updates have started. */
async function openDraft(page: Page) {
  const draft = await storeNewDraft();
  const line = page.waitForRequest("**/api/v1/live");
  await signInAs(page, "SUPPORT");
  await page.goto(`/orders/${draft.orderNo}`);
  await expect(quantityOn(page)).toHaveValue("2");
  await line;
  await untilQuiet(page);
  return draft;
}

/** Runs `change`, and waits until the page has asked for this order again because of it. */
async function askedAgainAfter(
  page: Page,
  orderNo: string,
  change: () => Promise<unknown>,
) {
  await change();
  // Only now: a request that left before the change says nothing about it. The
  // page is told a quarter of a second after the change is stored, or later.
  const request = await page.waitForRequest(
    (sent) => new URL(sent.url()).pathname === `/api/v1/orders/${orderNo}`,
  );
  await (await request.response())?.finished();
}

test.describe("What a colleague does", () => {
  test("shows in an open list and in its count within seconds, without a reload", async ({
    page,
  }) => {
    await submitNewOrder();
    const line = page.waitForRequest("**/api/v1/live");
    await signInAs(page, "PRODUCT_MANAGER");
    await page.goto("/workflows");
    const waiting = page.getByRole("region", { name: "Waiting on you" });
    await expect(waiting.getByRole("listitem").first()).toBeVisible();
    await line;
    await untilQuiet(page);
    const document = await page.evaluateHandle(() => window.document);
    const inMenu = page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link")
      .filter({ hasText: "My tasks" });
    const count = async () =>
      Number(/\d+/.exec(await inMenu.innerText())?.[0] ?? "0");
    const before = await count();

    // The list also asks by itself, every half minute. Three orders one after
    // the other, each there within 14 seconds, cannot come from that. It mostly
    // takes one or two, but a page that was told of much lately takes its time.
    for (let orders = 1; orders <= 3; orders += 1) {
      const orderNo = await submitNewOrder();
      await expect(waiting.getByText(orderNo).first()).toBeVisible({
        timeout: 14_000,
      });
      await expect.poll(count).toBeGreaterThanOrEqual(before + orders);
    }
    expect(
      await document.evaluate((opened) => opened === window.document),
    ).toBe(true);
    await expect(noticeOn(page)).toHaveCount(0);
  });

  test("does not touch a form that is being typed in: the page says that it has changed, and shows the latest when asked", async ({
    page,
  }) => {
    const draft = await openDraft(page);
    const quantity = quantityOn(page);
    const notice = noticeOn(page);
    await quantity.fill("5");
    const place = await quantity.boundingBox();

    await test.step("another order's change is no news here", async () => {
      await askedAgainAfter(page, draft.orderNo, submitNewOrder);
      // The notice is drawn with the answer, so half a second is ample.
      await page.waitForTimeout(500);
      await expect(notice).toHaveCount(0);
    });

    await test.step("this order's is, and nothing moves or changes for it", async () => {
      await changeDraft("PRODUCT_MANAGER", draft, "7");
      await expect(notice).toContainText("Something on this page has changed.");
      await expect(quantity).toHaveValue("5");
      await expect(quantity).toBeFocused();
      expect(await quantity.boundingBox()).toEqual(place);
      await checkPage(page);
    });

    await test.step("the page asks before what was typed is lost", async () => {
      await notice.getByRole("button", { name: "Show the latest" }).click();
      await expect(notice).toContainText(
        "What you typed here and did not save may be lost.",
      );
      await expect(quantity).toHaveValue("5");
      await notice.getByRole("button", { name: "Show it anyway" }).click();
      await expect(quantity).toHaveValue("7");
      await expect(notice).toHaveCount(0);
      await expect(page.locator("main")).toBeFocused();
    });

    await test.step("the form can be saved again, over what the colleague saved", async () => {
      await quantity.fill("8");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        page.getByText(`Order ${draft.orderNo} saved`),
      ).toBeVisible();
      await expect(notice).toHaveCount(0);
    });
  });

  test("is told after a break in the network too", async ({
    page,
    context,
  }) => {
    const draft = await openDraft(page);
    await context.setOffline(true);
    await changeDraft("PRODUCT_MANAGER", draft, "7");
    await page.waitForTimeout(1_500);
    await expect(noticeOn(page)).toHaveCount(0);

    await context.setOffline(false);
    await expect(noticeOn(page)).toBeVisible({ timeout: 15_000 });
    // Not shown unseen, as a page that asks by itself on a network that is back would do.
    await expect(quantityOn(page)).toHaveValue("2");
    await noticeOn(page)
      .getByRole("button", { name: "Show the latest" })
      .click();
    await expect(quantityOn(page)).toHaveValue("7");
  });
});
