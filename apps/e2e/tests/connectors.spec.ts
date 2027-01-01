import {
  checkPage,
  expect,
  expectRefused,
  signInAs,
  test,
} from "../src/index.js";

// P-20 step 3a: the connectors page. The System admin holds settings.manage and
// sees the connector this stack reads through; any other role has no entry and
// is refused at the address and by the API.

test.describe("Connectors", () => {
  test("The System admin opens Connectors and sees the connector as a mock, up, with the five app-owned kinds marked synthetic", async ({
    page,
  }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/connectors");
    await expect(
      page.getByRole("heading", { name: "Connectors", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("Mock", { exact: true })).toBeVisible();
    await expect(page.getByText("Up", { exact: true })).toBeVisible();
    // The default source is the synthetic set, which takes no writes.
    await expect(page.getByText("Writes:")).toBeVisible();
    await expect(page.getByText("not available")).toBeVisible();
    const kinds = page.getByRole("table", {
      name: "Which records are read through this connector",
    });
    for (const name of [
      "Sales orders",
      "Purchase orders",
      "SPRs",
      "Last agreed prices",
      "Units sold each month",
    ]) {
      await expect(
        kinds
          .getByRole("row", { name })
          .getByText("OrderPilot's own synthetic data"),
      ).toBeVisible();
    }
    await checkPage(page);
  });

  test("Check connections updates the Last checked time", async ({ page }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/connectors");
    await expect(page.getByText("Last checked")).toBeVisible();
    const done = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/connectors/") &&
        res.url().endsWith("/check") &&
        res.request().method() === "POST",
    );
    await page.getByRole("button", { name: /Check connections/ }).click();
    const res = await done;
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { data: { checkedAt: string } };
    const age = Date.now() - new Date(body.data.checkedAt).getTime();
    expect(Math.abs(age)).toBeLessThan(60_000);
    await expect(
      page.getByRole("button", { name: /Check connections/ }),
    ).not.toHaveAttribute("aria-busy", "true");
  });

  test("Support has no Connectors entry and is refused at the address", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(nav.getByRole("link").first()).toBeVisible();
    await expect(nav.getByRole("link", { name: "Connectors" })).toHaveCount(0);
    await page.goto("/connectors");
    await expect(
      page.getByRole("heading", { name: "You do not have access" }),
    ).toBeVisible();
    await expectRefused("SUPPORT", "GET", "/connectors");
    await expectRefused("SUPPORT", "POST", "/connectors/offline/check");
  });
});
