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
// and the page the bell leads to (#755). Nothing is made up here: two kinds of
// task get shorter times, and the worker's own look, once a minute, sends what
// is due by them.

const DAY = 24 * 60;
/** The times as the seed has them, and what this set changes. */
const KINDS = {
  // Support is reminded a minute after the task starts.
  REQUEST_PO_REVISION: {
    seeded: {
      dueAfterMinutes: DAY,
      remindBeforeMinutes: 4 * 60,
      escalateAfterMinutes: DAY,
      escalateToRole: "APPROVER",
    },
    changed: { remindBeforeMinutes: DAY - 1 },
  },
  // The samples' approvals are late two minutes after the seed made them.
  APPROVE_SPR: {
    seeded: {
      dueAfterMinutes: DAY,
      remindBeforeMinutes: 4 * 60,
      escalateAfterMinutes: 0,
      escalateToRole: "MANAGEMENT",
    },
    changed: { dueAfterMinutes: 2, remindBeforeMinutes: 1 },
  },
};

async function setTimes(which: "seeded" | "changed") {
  for (const [kind, times] of Object.entries(KINDS)) {
    const set = await callAs(
      "SYSTEM_ADMIN",
      "PUT",
      `/workflows/sla-settings/${kind}`,
      { ...times.seeded, ...(which === "changed" ? times.changed : {}) },
    );
    expect(set.status, kind).toBe(200);
  }
}
test.beforeAll(() => setTimes("changed"));
test.afterAll(() => setTimes("seeded"));

/** A minute until the reminder is due, a minute until the worker looks, and some room. */
const SENT = { timeout: 150_000 };

/** How many reminders about stored orders have gone out to Support so far. */
async function sentToSupport() {
  const { body } = await callAs(
    "SUPPORT",
    "GET",
    "/workflows/reminders/for-me?source=stored",
  );
  return (body as { meta: { total: number } }).meta.total;
}

const bellWith = (page: Page, count: number) =>
  page.getByRole("button", {
    name: `Notifications: ${String(count)} reminder${count === 1 ? "" : "s"}`,
    exact: true,
  });
const sentTo = (page: Page) =>
  page.getByRole("region", { name: "Sent to you" });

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
      const count = (await sentToSupport()) + 1;
      await signInAs(page, "SUPPORT");
      await page.goto("/orders");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const orderNo = await holdNewOrderForStock();

      const bell = bellWith(page, count);
      await expect(bell).toBeVisible(SENT);
      await bell.click();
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
      await bell.click();
      await page
        .getByRole("link", { name: `See all (${String(count)})` })
        .click();
      await expect(page).toHaveURL("/workflows/reminders");
      await expect(
        sentTo(page).getByRole("link", { name: orderNo }),
      ).toBeVisible();
      await expect(
        page.getByText(`${String(count)} record${count === 1 ? "" : "s"}`, {
          exact: true,
        }),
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
