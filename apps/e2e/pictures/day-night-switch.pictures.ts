import type { Page } from "@playwright/test";
import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// The day-night switch (#689): in the bar, in the phone's menu, on the sign-in
// page, and large, also on its way from one end to the other.

const theSwitch = (page: Page) =>
  page.getByRole("switch", { name: "Light theme" });

async function openHome(page: Page) {
  await signInAs(page, "SUPPORT");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

async function openSignIn(page: Page) {
  await page.goto("/login");
  await expect(theSwitch(page)).toBeVisible();
  await untilQuiet(page);
}

test.describe("in the bar", () => {
  test.use({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 });

  test("of a laptop", async ({ page, picture }) => {
    await openHome(page);
    await picture("topbar-1366", page.locator(".dx-bar"));
  });
});

test.describe("in the bar of a tablet", () => {
  test.use({
    viewport: { width: 820, height: 1180 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });

  test("with a finger", async ({ page, picture }) => {
    await openHome(page);
    await picture("topbar-820-touch", page.locator(".dx-bar"));
  });
});

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });

  test("at the foot of the menu", async ({ page, picture }) => {
    await openHome(page);
    await page.getByRole("button", { name: "Open navigation menu" }).tap();
    await expect(page.getByRole("dialog")).toBeVisible();
    await picture("menu-390");
    await picture("menu-foot-390", page.locator(".dx-sheet-extras"));
  });

  test("on the sign-in page", async ({ page, picture }) => {
    await openSignIn(page);
    await picture("signin-390");
  });
});

test("on the sign-in page", async ({ page, picture }) => {
  await openSignIn(page);
  await picture("signin-1440");
});

test.describe("large", () => {
  test.use({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 6 });

  test("at rest, under the keyboard, and dragged from end to end", async ({
    page,
    picture,
  }, { project }) => {
    await openHome(page);
    const knob = theSwitch(page);
    const day = project.name === "light";
    await picture("switch", knob);

    const box = await knob.boundingBox();
    if (!box) throw new Error("The switch is not drawn");
    const y = box.y + box.height / 2;
    // The knob's middle is 18 px from either end, so its way is 33 px.
    const [from, to] = day ? [51, 18] : [18, 51];
    await page.mouse.move(box.x + from, y);
    await page.mouse.down();
    for (const [index, share] of [0.25, 0.5, 0.75, 1].entries()) {
      await page.mouse.move(box.x + from + (to - from) * share, y);
      await picture(`drag-${String(index + 1)}`, knob, { held: true });
    }
    // Back where it was, so that letting go chooses nothing.
    await page.mouse.move(box.x + from, y);
    await page.mouse.up();
    await expect(knob).toBeChecked({ checked: day });
  });
});
