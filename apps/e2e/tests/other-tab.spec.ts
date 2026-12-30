import { salesOrderResponseSchema } from "@orderpilot/shared";
import {
  callAs,
  checkPage,
  expect,
  keepWhoIsSignedInBack,
  leaveAndComeBack,
  signInAs,
  signInAtAnotherTab,
  storeNewDraft,
  submitNewOrder,
  test,
  untilQuiet,
} from "../src/index.js";
import { takeProblems } from "../src/watch.js";

// Somebody signs in at another tab of the same browser. A tab that still shows
// the person before must not send what they press as the new one (#715). Each
// test here has a sign-in of its own, because somebody else takes its cookies
// over.

const WHY =
  "Another tab signed in, and all tabs share one sign-in. Nothing you pressed here since then was sent.";

test("a press in a tab that is somebody else's by now is not sent, and what was typed is kept for the one who typed it", async ({
  page,
}) => {
  const draft = await storeNewDraft();
  const address = `/orders/${draft.orderNo}`;
  const quantity = page.getByRole("textbox", { name: "Quantity, line 1" });
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto(address);
  await expect(quantity).toHaveValue("2");
  await untilQuiet(page);
  await quantity.fill("5");

  const sent: string[] = [];
  page.on("request", (request) => {
    sent.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  const changes = () => sent.filter((request) => !request.startsWith("GET "));
  // The tab would find out by itself within seconds. Here the press comes first.
  const tell = await keepWhoIsSignedInBack(page);
  // A Product manager may change a draft as well, so the server would let it pass.
  await signInAtAnotherTab(page, "Priya Nair");
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await test.step("the tab asks who is signed in now, and sends nothing", async () => {
    await expect
      .poll(() => changes().length > 0 || sent.includes("GET /api/v1/auth/me"))
      .toBe(true);
    expect(changes()).toEqual([]);
  });
  tell();

  await test.step("it says whose it is, and shows them the order as it is stored", async () => {
    await expect(
      page.getByText("You are now Priya Nair, Product manager"),
    ).toBeVisible();
    await expect(page.getByText(WHY)).toBeVisible();
    await expect(page.locator(".dx-person")).toContainText("Priya Nair");
    await expect(page).toHaveURL((url) => url.pathname === address);
    await expect(quantity).toHaveValue("2");
    await expect(page.locator("main")).toBeFocused();
    await checkPage(page);
    expect(changes()).toEqual([]);
    const { body } = await callAs("SUPPORT", "GET", address);
    const stored = salesOrderResponseSchema.parse(body).data;
    expect(stored.version).toBe(draft.version);
    expect(stored.lines).toEqual(draft.lines);
  });

  await test.step("Support is back, and finds what they typed", async () => {
    await signInAtAnotherTab(page, "Mei Tan");
    await page.goto(address);
    await expect(quantity).toHaveValue("5");
    await expect(page.getByText(/Draft restored/)).toBeVisible();
  });
});

test("a tab that nobody touches becomes the new person's as well, and goes Home", async ({
  page,
}) => {
  const line = page.waitForRequest("**/api/v1/live");
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/workflows");
  await expect(page.locator(".dx-person")).toContainText("Mei Tan");
  await line;
  await untilQuiet(page);

  await signInAtAnotherTab(page, "Grace Ong");
  // The server has news, so the tab asks for it, and learns who is there now.
  await submitNewOrder();

  await expect(page.getByText("You are now Grace Ong, Finance")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(
    page.getByRole("heading", {
      name: /Good (morning|afternoon|evening), Grace/,
    }),
  ).toBeVisible();
  await checkPage(page);
});

test("a tab whose person has signed out at another one becomes the next person's", async ({
  page,
  context,
}) => {
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/workflows");
  await expect(page.locator(".dx-person")).toContainText("Mei Tan");
  await untilQuiet(page);
  const other = await context.newPage();
  await other.goto("/");

  await test.step("Support signs out at the other tab, and this one finds its session over", async () => {
    await other.getByRole("button", { name: "Account menu" }).click();
    await other.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(other).toHaveURL((url) => url.pathname === "/login");
    await leaveAndComeBack(page);
    await expect(
      page.getByRole("dialog", { name: "Your session ended" }),
    ).toBeVisible();
    // The server refuses to renew a session that has no cookies.
    for (const problem of takeProblems(page)) {
      expect(problem).toContain("403 from POST /api/v1/auth/refresh");
    }
  });

  await test.step("Finance signs in there, and somebody comes back to this tab", async () => {
    await other.getByRole("button", { name: "Finance" }).click();
    await expect(other.locator(".dx-person")).toContainText("Grace Ong");
    await other.close();
    await leaveAndComeBack(page);

    await expect(
      page.getByText("You are now Grace Ong, Finance"),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".dx-person")).toContainText("Grace Ong");
    await expect(page).toHaveURL((url) => url.pathname === "/");
    await expect(page.locator("main")).toBeFocused();
    await checkPage(page);
  });
});
