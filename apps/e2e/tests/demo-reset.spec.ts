import type { Page } from "@playwright/test";
import {
  endSession,
  renewSessions,
  startDemoFresh,
} from "../src/ended-sessions.js";
import {
  expect,
  expectNoAxeFaults,
  signInAs,
  test,
  testWithNetwork,
  untilQuiet,
} from "../src/index.js";

// #731, ADR 0126: the live demo goes back to its sample data every night, and
// every sign-in ends with it. A page that is open then says so and leads to the
// sign-in page: what it shows, and what was typed into it, belongs to records
// that are gone. A session that only ran out keeps both, as before.

const TYPED = "TYPED-BEFORE-IT-ENDED";

const poNumber = (page: Page) =>
  page.getByRole("textbox", { name: /Customer PO number/ });

/** How many drafts of forms this browser keeps. */
const draftsIn = (page: Page) =>
  page.evaluate(
    () =>
      Object.keys(localStorage).filter((key) => key.startsWith("op.draft."))
        .length,
  );

/** Support has typed into a new order, and the browser keeps it as a draft. */
async function typeIntoNewOrder(page: Page): Promise<void> {
  await signInAs(page, "SUPPORT");
  await page.goto("/orders/new");
  await poNumber(page).fill(TYPED);
  await expect.poll(() => draftsIn(page)).toBe(1);
  await untilQuiet(page);
}

const startedFresh = (page: Page) =>
  page.getByRole("dialog", { name: "The demo started fresh" });

/** The sign-in page, with no way back to the page that was open, and nothing left of it. */
async function expectSignInPage(page: Page): Promise<void> {
  await expect(page).toHaveURL(
    ({ pathname, search }) => `${pathname}${search}` === "/login",
  );
  await expect(
    page.getByText("The demo starts fresh every night."),
  ).toBeVisible();
  expect(await draftsIn(page)).toBe(0);
}

testWithNetwork(
  "a page that is only open says by itself that the demo started fresh, and leads to the sign-in page",
  async ({ page, network }) => {
    const line = page.waitForRequest("**/api/v1/live");
    await typeIntoNewOrder(page);
    await line;

    // As at night: the server is away for a moment, and is another one after it.
    await network.cut(page.context());
    await startDemoFresh(page);
    await network.mend(page.context());
    const dialog = startedFresh(page);
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(dialog).toContainText(
      "It goes back to its sample data every night, so what was entered before is gone.",
    );
    // One way on, and it is not a sign-in over a page that has nothing behind it.
    const signIn = dialog.getByRole("button");
    await expect(signIn).toHaveCount(1);
    await expect(signIn).toHaveText("Sign in again");
    await expect(signIn).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await expectNoAxeFaults(page, "[role=dialog]");

    // What was typed is not asked about on the way out.
    await page.keyboard.press("Enter");
    await expectSignInPage(page);

    await renewSessions(page);
    await page.getByRole("button", { name: /^Support/ }).click();
    await expect(
      page.getByRole("heading", { name: /^Good (morning|afternoon|evening),/ }),
    ).toBeVisible();
    await page.goto("/orders/new");
    await expect(poNumber(page)).toHaveValue("");
  },
);

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("somebody who is typing when the demo starts fresh is told so, and a tap leads to the sign-in page", async ({
    page,
  }) => {
    await typeIntoNewOrder(page);
    await startDemoFresh(page);
    // The search for a customer is the first thing that is asked after it.
    await page.getByRole("combobox", { name: /^Customer$/ }).fill("C-0001");
    const dialog = startedFresh(page);
    await expect(dialog).toBeVisible();
    await expectNoAxeFaults(page, "[role=dialog]");
    const signIn = dialog.getByRole("button", { name: "Sign in again" });
    const box = await signIn.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await signIn.tap();
    await expectSignInPage(page);
  });
});

test("a session that only ran out keeps the page and what was typed into it", async ({
  page,
}) => {
  await typeIntoNewOrder(page);
  await endSession(page, "SESSION_EXPIRED");
  await page.getByRole("combobox", { name: /^Customer$/ }).fill("C-0001");
  const dialog = page.getByRole("dialog", { name: "Your session ended" });
  await expect(dialog).toBeVisible();
  await renewSessions(page);
  await dialog.getByRole("button", { name: /^Support/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/orders\/new$/);
  await expect(poNumber(page)).toHaveValue(TYPED);
});
