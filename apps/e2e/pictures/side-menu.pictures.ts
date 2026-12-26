import type { Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { expect, signInAs } from "../src/index.js";
import { test } from "../src/picture.js";

// The side menu (#701): Spectra's mark, and the larger text and icons, on a
// laptop, a wide screen, a tablet and a phone, and in the rail.

async function openHome(page: Page, role: Role) {
  await signInAs(page, role);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

const windows: { name: string; role: Role; width: number; height: number }[] = [
  { name: "support-1536", role: "SUPPORT", width: 1536, height: 730 },
  { name: "approver-1536", role: "APPROVER", width: 1536, height: 730 },
  // Ten rows, the longest menu of any role.
  { name: "auditor-1536", role: "AUDITOR", width: 1536, height: 730 },
  { name: "admin-1536", role: "SYSTEM_ADMIN", width: 1536, height: 730 },
  // The longest role in the 16 rem panel of a common laptop.
  { name: "approver-1366", role: "APPROVER", width: 1366, height: 768 },
  { name: "support-1920", role: "SUPPORT", width: 1920, height: 950 },
  { name: "support-1024", role: "SUPPORT", width: 1024, height: 768 },
  { name: "support-rail-1000", role: "SUPPORT", width: 1000, height: 768 },
];

for (const { name, role, width, height } of windows) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("the menu", async ({ page, picture }) => {
      await openHome(page, role);
      await picture(`menu-${name}`);
    });
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the menu", async ({ page, picture }) => {
    await openHome(page, "SUPPORT");
    await page.getByRole("button", { name: "Open navigation menu" }).tap();
    await expect(page.getByRole("dialog")).toBeVisible();
    await picture("menu-support-390");
  });

  test("the sign-in page", async ({ page, picture }) => {
    await page.goto("/login");
    await expect(page.getByText("OrderPilot").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await picture("sign-in-390");
  });
});

test("the sign-in page", async ({ page, picture }) => {
  await page.goto("/login");
  await expect(page.getByText("OrderPilot").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await picture("sign-in-1440");
});
