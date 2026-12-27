import type { Page, Request } from "@playwright/test";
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

const asksFor = (request: Request, orderNo: string) =>
  new URL(request.url()).pathname === `/api/v1/orders/${orderNo}`;

/**
 * Support has a draft open with 2 pieces on its line. The live updates have
 * started, and the page has asked again for what may have changed before that:
 * from here on, only a change makes it ask.
 */
async function openDraft(page: Page) {
  const draft = await storeNewDraft();
  let answers = 0;
  page.on("response", (answer) => {
    if (asksFor(answer.request(), draft.orderNo)) answers += 1;
  });
  const opening = page.waitForRequest("**/api/v1/live");
  await signInAs(page, "SUPPORT");
  await page.goto(`/orders/${draft.orderNo}`);
  await expect(quantityOn(page)).toHaveValue("2");
  const stream = await opening;
  await expect.poll(() => answers).toBeGreaterThan(1);
  await untilQuiet(page);
  return { draft, stream };
}

/** The page's way to the server, which a test can cut and mend. */
async function networkOf(page: Page) {
  const browser = await page.context().newCDPSession(page);
  const set = (offline: boolean) =>
    browser.send("Network.emulateNetworkConditions", {
      offline,
      // Anything but 0. The browser cuts a request that is open already only
      // when that one began on a network that was being held back, so the
      // usual `context.setOffline` leaves the stream alive.
      latency: 1,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  await browser.send("Network.enable");
  await set(false);
  return { cut: () => set(true), mend: () => set(false) };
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
  const request = await page.waitForRequest((sent) => asksFor(sent, orderNo));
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
    const { draft } = await openDraft(page);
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

  test("is told after a break in the network too", async ({ page }) => {
    await page.clock.install();
    const network = await networkOf(page);
    const { draft, stream } = await openDraft(page);
    // Old enough to be asked for by itself once the network is back. A record
    // is not: its new answer would come unseen, with nothing left to tell.
    await page.clock.fastForward("00:31");
    await untilQuiet(page);

    await network.cut();
    await changeDraft("PRODUCT_MANAGER", draft, "7");
    // The word of the change is what finds the stream broken.
    await expect.poll(() => stream.failure()).not.toBeNull();
    await expect(noticeOn(page)).toHaveCount(0);

    await network.mend();
    await expect(noticeOn(page)).toBeVisible({ timeout: 15_000 });
    await expect(quantityOn(page)).toHaveValue("2");
    await noticeOn(page)
      .getByRole("button", { name: "Show the latest" })
      .click();
    await expect(quantityOn(page)).toHaveValue("7");
  });
});
