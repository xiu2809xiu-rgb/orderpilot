import { COOKIES } from "@orderpilot/shared";
import { checkPage, expect, signInAs, test } from "../src/index.js";
import { takeProblems } from "../src/watch.js";

// A server that is away for a moment signs nobody out (#706). The session ends
// on the server's own no, and on nothing else. A test that renews has a sign-in
// of its own: a renewal spends the refresh token the other tests share.

const RENEWAL = "**/api/v1/auth/refresh";

test("a page opened while the server is away says so at its own address, and opens on Try again", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  await page.route("**/api/v1/auth/**", (route) => route.abort());
  await page.goto("/master-data/items?search=cable");

  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("OrderPilot cannot be reached", {
    timeout: 20_000,
  });
  await expect(page.locator("main")).toContainText(
    "This has not signed you out.",
  );
  const address = /\/master-data\/items\?search=cable$/;
  await expect(page).toHaveURL(address);

  await test.step("the page is as good as any other", async () => {
    // The requests that were cut on purpose, and nothing else.
    for (const problem of takeProblems(page)) {
      expect(problem).toContain("net::ERR_FAILED");
    }
    await checkPage(page);
  });

  await page.unroute("**/api/v1/auth/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(title).toHaveText("Items");
  await expect(page).toHaveURL(address);
});

test("an open page stays when the session cannot be renewed, and goes on once it can", async ({
  page,
  context,
}) => {
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/master-data/items");
  const rows = page.locator("main tbody tr");
  await expect(rows.first()).toBeVisible();

  // The server that would renew the access token is restarting, and the token is over.
  await page.route(RENEWAL, (route) =>
    route.fulfill({
      status: 502,
      contentType: "text/html",
      body: "<html>Bad gateway</html>",
    }),
  );
  await context.clearCookies({ name: COOKIES.access });
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Customers" })
    .click();
  const main = page.locator("main");
  await expect(main.getByRole("alert")).toContainText(
    "The server had a problem.",
    { timeout: 20_000 },
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.unroute(RENEWAL);
  await main.getByRole("button", { name: "Try again" }).click();
  await expect(rows.first()).toBeVisible();
  await expect(page).toHaveURL(/\/master-data\/customers$/);
});

test("two tabs that open together spend one refresh token, and both stay signed in", async ({
  page,
  context,
}) => {
  // As a browser does that opens its tabs again in the morning.
  await signInAs(page, "SUPPORT", { fresh: true });
  await context.clearCookies({ name: COOKIES.access });
  const tabs = [page, await context.newPage()];
  let renewals = 0;
  // Held for so long that a tab which did not wait for the other would have asked too.
  await context.route(RENEWAL, async (route) => {
    renewals += 1;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.continue();
  });
  await Promise.all(tabs.map((tab) => tab.goto("/settings")));
  for (const tab of tabs) {
    await expect(
      tab.getByRole("heading", { level: 1, name: "Settings" }),
    ).toBeVisible();
  }
  expect(renewals).toBe(1);
});
