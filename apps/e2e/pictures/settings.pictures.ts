import type { Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { flatPng } from "../src/flat-png.js";
import { callAs, expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// Settings: every section on a laptop, the Account page at the other widths,
// and the states of that page that a person only meets with a picture or an
// availability of their own. What a test changes it puts back.

/** A phone: its scroll bar lies over the page, where a narrow window's takes room. */
const PHONE = { hasTouch: true, isMobile: true } as const;

async function open(page: Page, role: Role, section: string) {
  await signInAs(page, role);
  await page.goto(`/settings?section=${section}`);
  await expect(
    page
      .getByRole("navigation", { name: "Settings sections" })
      .locator('[aria-current="page"]'),
  ).toBeVisible();
  await untilQuiet(page);
}

const PAGES = [
  {
    role: "SUPPORT",
    name: "support",
    sections: ["account", "privacy", "appearance", "ai", "shortcuts", "help"],
  },
  {
    role: "SYSTEM_ADMIN",
    name: "admin",
    sections: ["account", "ai", "controls", "health", "pictures"],
  },
] as const;

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const { role, name, sections } of PAGES) {
    for (const section of sections) {
      test(`${name}: ${section}`, async ({ page, picture }) => {
        await open(page, role, section);
        await picture(`settings-${name}-${section}-1440`);
      });
    }
  }
});

for (const { size, device } of [
  { size: "1440-whole", device: { viewport: { width: 1440, height: 2000 } } },
  { size: "1920", device: { viewport: { width: 1920, height: 1080 } } },
  { size: "1024", device: { viewport: { width: 1024, height: 768 } } },
  { size: "820", device: { viewport: { width: 820, height: 1180 } } },
  { size: "390", device: { viewport: { width: 390, height: 844 }, ...PHONE } },
  {
    size: "390-whole",
    device: { viewport: { width: 390, height: 2900 }, ...PHONE },
  },
]) {
  test.describe(`the Account page at ${size}`, () => {
    test.use(device);

    test("as it opens", async ({ page, picture }) => {
      await open(page, "SUPPORT", "account");
      await picture(`settings-support-account-${size}`);
    });
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, ...PHONE });

  for (const section of ["appearance", "help"]) {
    test(section, async ({ page, picture }) => {
      await open(page, "SUPPORT", section);
      await picture(`settings-support-${section}-390`);
    });
  }
});

/** Answers as if two-step were on, so that no demo account has to turn it on. */
async function twoStepOn(page: Page) {
  await page.route("**/api/v1/auth/two-step", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: object };
    await route.fulfill({
      response,
      json: {
        data: {
          ...body.data,
          state: "on",
          enabledAt: "2026-11-23T02:00:00.000Z",
          recoveryCodesLeft: 2,
        },
      },
    });
  });
}

test.describe("what a person may meet on the Account page", () => {
  test.use({ viewport: { width: 1440, height: 1300 } });

  test("the full list of what the role can do", async ({ page, picture }) => {
    await open(page, "SUPPORT", "account");
    await page.getByText("The full list").click();
    await expect(
      page
        .getByRole("region", { name: "What you can do" })
        .getByRole("term")
        .first(),
    ).toBeVisible();
    await picture("settings-support-full-list-1440");
  });

  for (const { size, viewport } of [
    { size: "1440", viewport: { width: 1440, height: 1300 } },
    { size: "390", viewport: { width: 390, height: 1700 } },
  ]) {
    test(`two-step on, with few recovery codes left, at ${size}`, async ({
      page,
      picture,
    }) => {
      await page.setViewportSize(viewport);
      await twoStepOn(page);
      await open(page, "SUPPORT", "account");
      await expect(
        page.getByText("Only 2 left. Make new codes soon."),
      ).toBeVisible();
      await picture(`settings-two-step-on-${size}`);
    });
  }

  test("an availability that ends by itself", async ({ page, picture }) => {
    const set = (value: string) =>
      callAs("SUPPORT", "PUT", "/availability/mine", { value });
    await set("DO_NOT_DISTURB");
    try {
      await open(page, "SUPPORT", "account");
      await picture("settings-support-away-1440");
    } finally {
      await set("AVAILABLE");
    }
  });

  test("a picture before it is sent, and while it waits", async ({
    page,
    picture,
  }) => {
    await open(page, "PRODUCT_MANAGER", "account");
    await page.locator('input[type="file"]').setInputFiles({
      name: "flat-colour.png",
      mimeType: "image/png",
      buffer: flatPng(320, 200, [34, 139, 120]),
    });
    const send = page.getByRole("button", { name: "Send for review" });
    await expect(send).toBeVisible();
    await picture("settings-picture-chosen-1440");
    await send.click();
    await expect(
      page.getByText("Waiting for review", { exact: true }),
    ).toBeVisible();
    await untilQuiet(page);
    await picture("settings-picture-waiting-1440");
    await page.getByRole("button", { name: "Remove picture" }).click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Choose a picture" }),
    ).toBeVisible();
  });
});
