import type { Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { flatPng } from "../src/flat-png.js";
import { callAs, expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// The circle of a person (#725): in the side panel, in the rail, on the profile
// card with each availability, with a picture of their own, and in the list a
// reviewer reads. Each part is taken alone and at three times its size, because
// the question is what happens between a letter, a ring and a dot. What a test
// changes it puts back.

const SCALE = 3;
/** A warm colour, so that the ring round it can be seen. Never a photo of anybody. */
const OWN = flatPng(320, 320, [201, 138, 92]);

const panelRow = (page: Page) => page.locator(".dx-person-row");
const profile = (page: Page) => page.getByRole("region", { name: "Profile" });

async function openAccount(page: Page, role: Role) {
  await signInAs(page, role);
  await page.goto("/settings?section=account");
  await expect(profile(page).locator(".ap-ring")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Choose (a picture|another)$/ }),
  ).toBeVisible();
  await untilQuiet(page);
}

test.describe("on a laptop", () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: SCALE,
  });

  test("the panel and the rail", async ({ page, picture }) => {
    await openAccount(page, "SUPPORT");
    await picture("avatar-panel", panelRow(page));
    await page.getByRole("button", { name: "Collapse the panel" }).click();
    await untilQuiet(page);
    await picture("avatar-rail", panelRow(page));
    await page.getByRole("button", { name: "Expand the panel" }).click();
  });

  test("the profile card, with each availability", async ({
    page,
    picture,
  }) => {
    const set = (value: string) =>
      callAs("SUPPORT", "PUT", "/availability/mine", { value });
    try {
      for (const value of ["AVAILABLE", "FOCUSING", "DO_NOT_DISTURB"]) {
        await set(value);
        await openAccount(page, "SUPPORT");
        await picture(
          `avatar-card-${value.toLowerCase().replaceAll("_", "-")}`,
          profile(page),
        );
      }
    } finally {
      await set("AVAILABLE");
    }
  });

  test("a picture of one's own: waiting, in the reviewer's list, and approved", async ({
    page,
    picture,
  }) => {
    await openAccount(page, "PRODUCT_MANAGER");
    await page.locator('input[type="file"]').setInputFiles({
      name: "flat-colour.png",
      mimeType: "image/png",
      buffer: OWN,
    });
    await page.getByRole("button", { name: "Send for review" }).click();
    await expect(
      page.getByText("Waiting for review", { exact: true }),
    ).toBeVisible();
    try {
      await untilQuiet(page);
      await picture("avatar-card-waiting", profile(page));

      await signInAs(page, "SYSTEM_ADMIN");
      await page.goto("/settings?section=pictures");
      const approve = page.getByRole("button", { name: /^Approve/ });
      await expect(approve).toBeVisible();
      await untilQuiet(page);
      await picture("avatar-review-row", page.locator("li", { has: approve }));
      await approve.click();
      await expect(approve).toHaveCount(0);

      await openAccount(page, "PRODUCT_MANAGER");
      await expect(profile(page).locator("img")).toBeVisible();
      await picture("avatar-card-own-picture", profile(page));
      await picture("avatar-panel-own-picture", panelRow(page));
    } finally {
      await openAccount(page, "PRODUCT_MANAGER");
      await page.getByRole("button", { name: "Remove picture" }).click();
      await page.getByRole("button", { name: "Remove", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Choose a picture" }),
      ).toBeVisible();
    }
  });
});

test.describe("the whole window", () => {
  test("on a laptop", async ({ page, picture }) => {
    await openAccount(page, "SUPPORT");
    await picture("avatar-account-1440");
  });

  test.describe("on a phone", () => {
    test.use({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });

    test("the Account page, and the menu", async ({ page, picture }) => {
      await openAccount(page, "SUPPORT");
      await picture("avatar-account-390");
      await page.getByRole("button", { name: "Open navigation menu" }).tap();
      await expect(page.getByRole("dialog")).toBeVisible();
      await picture("avatar-menu-390");
    });
  });
});
