import type { Locator, Page, Request } from "@playwright/test";
import {
  changeDraft,
  checkPage,
  expect,
  signInAs,
  storeNewDraft,
  submitNewOrder,
  test,
  testWithNetwork,
  untilQuiet,
} from "../src/index.js";

// P-15 step 2, ADR 0111: what one person does reaches the open pages of the
// others by itself. A list and a count show it within seconds, once nobody is in
// the middle of something there. A page about one record never changes under
// somebody who is reading or typing: it says that there is something newer, and
// shows it when it is asked to.

const noticeOn = (page: Page) => page.getByTestId("page-changed");

const quantityOn = (page: Page) =>
  page.getByRole("textbox", { name: "Quantity, line 1" });

const asksFor = (request: Request, orderNo: string) =>
  new URL(request.url()).pathname === `/api/v1/orders/${orderNo}`;

const TASKS = "/api/v1/workflows/tasks";
/** What the number on the bell is read from. */
const REMINDERS = "/api/v1/workflows/reminders/for-me";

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

/**
 * The Product manager has their tasks open, with one at least. When the stream
 * of live updates opens, the page asks once more for what it shows: from then
 * on, only a change makes it ask. `isTold` is false when there is no stream.
 */
async function openInbox(page: Page, isTold = true) {
  await submitNewOrder();
  let answers = 0;
  page.on("response", (answer) => {
    const { pathname, search } = new URL(answer.url());
    if (pathname === TASKS && !search.endsWith("pageSize=1")) answers += 1;
  });
  const line = page.waitForRequest("**/api/v1/live");
  await signInAs(page, "PRODUCT_MANAGER");
  await page.goto("/workflows");
  const waiting = page.getByRole("region", { name: "Waiting on you" });
  await expect(waiting.getByRole("listitem").first()).toBeVisible();
  await line;
  if (isTold) await expect.poll(() => answers).toBeGreaterThan(1);
  await untilQuiet(page);
  const inMenu = page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link")
    .filter({ hasText: "My tasks" });
  return {
    waiting,
    /** The number in the menu. */
    count: async () => Number(/\d+/.exec(await inMenu.innerText())?.[0] ?? "0"),
  };
}

type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

async function boxOf(target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (box === null) throw new Error("It is not on the screen.");
  return box;
}

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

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
    const { waiting, count } = await openInbox(page);
    const document = await page.evaluateHandle(() => window.document);
    const before = await count();

    const orderNo = await submitNewOrder();
    // It mostly takes a second or two, but a page that was told of much lately takes its time.
    await expect(waiting.getByText(orderNo).first()).toBeVisible({
      timeout: 14_000,
    });
    await expect.poll(count).toBeGreaterThan(before);
    expect(
      await document.evaluate((opened) => opened === window.document),
    ).toBe(true);
    await expect(noticeOn(page)).toHaveCount(0);
  });

  for (const [how, isTold] of [
    ["when the server tells of it", true],
    ["when the page looks for it, because the server cannot tell", false],
  ] as const) {
    test(`moves no row under a hand, and shows when the hand rests: ${how} (#719)`, async ({
      page,
    }) => {
      await page.clock.install();
      if (!isTold) {
        // As when too many of a person's pages listen already.
        await page.route("**/api/v1/live", (route) =>
          route.fulfill({
            status: 429,
            json: {
              error: {
                code: "RATE_LIMITED",
                message: "Too many",
                details: null,
                traceId: "none",
              },
            },
          }),
        );
      }
      const { waiting, count } = await openInbox(page, isTold);

      // Shortly before the page has been open for half a minute, which is when
      // it looks by itself. From here its time passes with the hand alone.
      const opened = await page.evaluate(() => Date.now());
      await page.clock.pauseAt(opened + 24_000);
      let steps = 0;
      const moveOn = async () => {
        steps += 1;
        await page.mouse.move(500 + (steps % 2) * 20, 400);
        await page.clock.runFor(100);
      };
      // What another test did a moment ago may have been on its way already.
      await moveOn();
      await untilQuiet(page);
      await moveOn();
      const before = await count();
      const asked: string[] = [];
      page.on("request", (request) => {
        asked.push(new URL(request.url()).pathname);
      });

      const orderNo = await submitNewOrder();
      // Nine seconds: a hand that never rests holds a list back for ten at most.
      while (steps < 90) {
        await moveOn();
        // The news itself takes real time.
        if (!asked.includes(REMINDERS)) await page.waitForTimeout(100);
      }
      // The number on the bell moves nothing, so it does not wait: the news is there.
      expect(asked).toContain(REMINDERS);
      expect(asked).not.toContain(TASKS);
      await expect(waiting.getByText(orderNo)).toHaveCount(0);
      expect(await count()).toBe(before);

      await page.clock.resume();
      await expect(waiting.getByText(orderNo).first()).toBeVisible();
      await expect.poll(count).toBeGreaterThan(before);
    });
  }

  test("waits while nobody uses the page, which says so, and shows as soon as somebody is back", async ({
    page,
  }) => {
    // The page's own clock, so that half an hour takes no time.
    await page.clock.install();
    const { waiting } = await openInbox(page);

    await page.clock.fastForward("31:00");
    const rests = page.getByTestId("page-rests");
    await expect(rests).toContainText(
      "This page stopped updating after half an hour without use.",
    );
    await checkPage(page);
    await untilQuiet(page);

    // Neither what a colleague does nor a whole night makes it ask, not even
    // to renew its sign-in: the server's database can sleep.
    const asked: string[] = [];
    page.on("request", (request) => {
      asked.push(request.url());
    });
    const orderNo = await submitNewOrder();
    await page.clock.fastForward("10:00:00");
    await page.waitForTimeout(2_000);
    expect(asked).toEqual([]);
    await expect(waiting.getByText(orderNo)).toHaveCount(0);

    await page.mouse.move(400, 300);
    await expect(rests).toHaveCount(0);
    await expect(waiting.getByText(orderNo).first()).toBeVisible();
  });

  test("does not touch a form that is being typed in: the page says that it has changed, and shows the latest when asked", async ({
    page,
  }) => {
    // High enough that the field is not at the foot, where the notice opens.
    await page.setViewportSize({ width: 1440, height: 900 });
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

  test("on a phone the notice covers neither the form's bar nor the field that has the focus", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { draft } = await openDraft(page);
    const quantity = quantityOn(page);
    const notice = noticeOn(page);
    await quantity.fill("5");
    // To the foot of the page, where the notice opens.
    await quantity.evaluate((field) => {
      field.scrollIntoView({ block: "end" });
    });
    const place = await boxOf(quantity);

    await changeDraft("PRODUCT_MANAGER", draft, "7");
    await expect(notice).toBeVisible();
    // It would be over the field if the page had stayed where it was.
    expect(overlap(await boxOf(notice), place)).toBe(true);
    expect(overlap(await boxOf(notice), await boxOf(quantity))).toBe(false);
    const save = page.getByRole("button", { name: "Save", exact: true });
    expect(overlap(await boxOf(notice), await boxOf(save))).toBe(false);
    await expect(save).toBeInViewport({ ratio: 1 });

    await notice.getByRole("button", { name: "Show the latest" }).click();
    // The words over the two buttons, not in a narrow column beside them.
    const words = await boxOf(notice.getByText("What you typed here"));
    const anyway = await boxOf(
      notice.getByRole("button", { name: "Show it anyway" }),
    );
    expect(words.y + words.height).toBeLessThanOrEqual(anyway.y);
  });

  testWithNetwork(
    "is told after a break in the network too",
    async ({ page, network }) => {
      await page.clock.install();
      const { draft, stream } = await openDraft(page);
      // Old enough to be asked for by itself once the network is back. A record
      // is not: its new answer would come unseen, with nothing left to tell.
      await page.clock.fastForward("00:31");
      await untilQuiet(page);

      await network.cut(page.context());
      await expect.poll(() => stream.failure()).not.toBeNull();
      await changeDraft("PRODUCT_MANAGER", draft, "7");

      await network.mend(page.context());
      await expect(noticeOn(page)).toBeVisible({ timeout: 15_000 });
      await expect(quantityOn(page)).toHaveValue("2");
      await noticeOn(page)
        .getByRole("button", { name: "Show the latest" })
        .click();
      await expect(quantityOn(page)).toHaveValue("7");
    },
  );
});
