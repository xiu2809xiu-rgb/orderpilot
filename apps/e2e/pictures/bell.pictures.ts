import type { Page } from "@playwright/test";
import {
  callAs,
  expect,
  holdNewOrderForStock,
  signInAs,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// A reminder that was really sent, on the bell of a page that was open before,
// and the page the bell leads to (#755). Nothing is made up here: the time of
// one kind of task is changed so that its reminder is due a minute after the
// task starts, and the worker's own look, once a minute, sends it.

const SLA = "/workflows/sla-settings/REQUEST_PO_REVISION";
/** The kind's own times, as the seed has them: due after a day, reminded four hours before. */
const DAY = 24 * 60;
const TIMES = {
  dueAfterMinutes: DAY,
  remindBeforeMinutes: 4 * 60,
  escalateAfterMinutes: DAY,
  escalateToRole: "APPROVER",
};

/** A minute until the reminder is due, a minute until the worker looks, and some room. */
const SENT = { timeout: 150_000 };

const bellOf = (page: Page) =>
  page.getByRole("button", { name: /^Notifications: \d+ reminders?$/ });
const sentTo = (page: Page) =>
  page.getByRole("region", { name: "Sent to you" });

test.beforeAll(async () => {
  const changed = await callAs("SYSTEM_ADMIN", "PUT", SLA, {
    ...TIMES,
    remindBeforeMinutes: DAY - 1,
  });
  expect(changed.status).toBe(200);
});
test.afterAll(async () => {
  await callAs("SYSTEM_ADMIN", "PUT", SLA, TIMES);
});

for (const { name, screen } of [
  { name: "1440", screen: { viewport: { width: 1440, height: 900 } } },
  {
    name: "390",
    screen: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
]) {
  test.describe(name, () => {
    test.use(screen);

    test("a reminder arrives while the page is open", async ({
      page,
      picture,
    }) => {
      test.slow();
      await signInAs(page, "SUPPORT");
      await page.goto("/orders");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const orderNo = await holdNewOrderForStock();

      await expect(bellOf(page)).toBeVisible(SENT);
      await bellOf(page).click();
      const reminder = page
        .getByRole("dialog")
        .getByRole("link")
        .filter({ hasText: orderNo });
      await expect(reminder).toBeVisible();
      await untilQuiet(page);
      await picture(`bell-support-${name}`);

      await reminder.click();
      await expect(page).toHaveURL(`/orders/${orderNo}`);

      // "See all" opens the page whose number is the bell's.
      const shown = (await bellOf(page).getAttribute("aria-label")) ?? "";
      const count = /\d+/.exec(shown)?.[0] ?? "";
      await bellOf(page).click();
      await page.getByRole("link", { name: `See all (${count})` }).click();
      await expect(page).toHaveURL("/workflows/reminders");
      await expect(
        sentTo(page).getByRole("link", { name: orderNo }),
      ).toBeVisible();
      await expect(
        page.getByText(new RegExp(`^${count} records?$`)),
      ).toBeAttached();
      await untilQuiet(page);
      await picture(`reminders-support-${name}`);
    });

    // The machine runs some of the samples too, and the sweep passes their late
    // approvals to Management.
    test("what went out about samples stands apart", async ({
      page,
      picture,
    }) => {
      test.slow();
      await signInAs(page, "MANAGEMENT");
      await page.goto("/workflows/reminders");
      const about = sentTo(page).getByText(/^\d+ about samples?$/);
      await expect(about).toBeVisible(SENT);
      await untilQuiet(page);
      await picture(`reminders-management-${name}`);
      await about.click();
      await expect(sentTo(page).getByRole("listitem").first()).toBeVisible();
      await untilQuiet(page);
      await picture(`reminders-management-open-${name}`);
    });
  });
}
