import type { Page } from "@playwright/test";
import { expect, signInAs, test, untilQuiet } from "../src/index.js";

// A page comes as files of its own when somebody opens it. The build decides
// which files those are and in which order the browser takes them (ADR 0137),
// so only the built app in a browser shows what goes wrong with them.

const openOrders = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Orders", exact: true })
    .click();

const ordersTable = (page: Page) =>
  page.getByRole("region", { name: "Orders table" });

test("a page's own styles win over those of the parts it is made of, on the first page and on the next", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  // Each box below has a rule of its page and one of the shared scroll box.
  // They weigh the same, so the style sheet that came last decides.
  await page.goto("/orders/SO-0006");
  const lines = page.getByRole("region", { name: "Order lines" });
  await expect(lines).toHaveCSS("box-shadow", "none");

  // Without a reload, so that the first page's style sheets are still there.
  await openOrders(page);
  await expect(ordersTable(page)).toHaveCSS("min-height", "256px");
});

test("a page whose files went with a release says so, and comes when it is tried again", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  await page.goto("/");
  await untilQuiet(page);

  // This is what the web server answers for a file of the release before.
  await page.route("**/assets/**", (route) => route.fulfill({ status: 404 }));
  await openOrders(page);
  await expect(
    page.getByRole("heading", { name: "Something went wrong" }),
  ).toBeVisible();

  // The index.html of the new release names files that are there.
  await page.unroute("**/assets/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(ordersTable(page)).toBeVisible();
});
