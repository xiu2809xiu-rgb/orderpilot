import type { Locator, Page } from "@playwright/test";
import { apiPath, authRoutes } from "@orderpilot/shared";
import {
  expect,
  expectNoAxeFaults,
  signInAs,
  test,
  untilQuiet,
} from "../src/index.js";

// The day-night switch (#689, ADR 0062) where people meet it: its size in the
// bar, in the phone's menu and on the sign-in page, and that a press, a key and
// a drag each turn the page. jsdom has no layout and no theme on the page.

const switchIn = (within: Page | Locator) =>
  within.getByRole("switch", { name: "Light theme" });

async function sizeOf(knob: Locator): Promise<string> {
  const box = await knob.boundingBox();
  if (!box) throw new Error("The switch is not drawn");
  return `${String(Math.round(box.width))} by ${String(Math.round(box.height))}`;
}

/** How far the switch's middle is below the middle of the sign-in page's bar, in pixels. */
async function belowTheMiddle(page: Page, knob: Locator): Promise<number> {
  const [bar, box] = [
    await page.locator("header").boundingBox(),
    await knob.boundingBox(),
  ];
  if (!bar || !box) throw new Error("The bar or the switch is not drawn");
  return box.y + box.height / 2 - (bar.y + bar.height / 2);
}

const expectDay = async (page: Page, knob: Locator) => {
  await expect(knob).toBeChecked();
  await expect(page.locator("html.dark")).toHaveCount(0);
};

const expectNight = async (page: Page, knob: Locator) => {
  await expect(knob).not.toBeChecked();
  await expect(page.locator("html.dark")).toHaveCount(1);
};

/** Takes the knob from its place by day and lets it go at the switch's other end. */
async function dragToNight(page: Page, knob: Locator): Promise<void> {
  const box = await knob.boundingBox();
  if (!box) throw new Error("The switch is not drawn");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.74, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, y);
  await page.mouse.move(box.x + box.width * 0.26, y);
  await page.mouse.up();
}

test("a press, a key and a drag of the bar's switch turn the page, and the choice stays", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  await page.goto("/");
  const knob = switchIn(page.locator(".dx-bar"));
  await expectDay(page, knob);
  // As tall as the bar's other controls.
  expect(await sizeOf(knob)).toBe("69 by 36");

  await knob.click();
  await expectNight(page, knob);
  await knob.press("Space");
  await expectDay(page, knob);
  await knob.press("Enter");
  await expectNight(page, knob);
  await knob.click();
  await expectDay(page, knob);

  await dragToNight(page, knob);
  await expectNight(page, knob);

  await page.reload();
  await expectNight(page, knob);
  await untilQuiet(page);
  await expectNoAxeFaults(page, ".dx-bar");
});

test("the sign-in page has the same switch before anybody signs in", async ({
  page,
}) => {
  await page.goto("/login");
  const knob = switchIn(page);
  await expectDay(page, knob);
  expect(await sizeOf(knob)).toBe("69 by 36");
  expect(await belowTheMiddle(page, knob)).toBeCloseTo(0, 0);
  await knob.click();
  await expectNight(page, knob);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("it stands at the foot of the menu, as tall as a finger needs", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await page.getByRole("button", { name: "Open navigation menu" }).tap();
    const knob = switchIn(page.getByRole("dialog"));
    await expectDay(page, knob);
    expect(await sizeOf(knob)).toBe("84 by 44");
    await knob.tap();
    await expectNight(page, knob);
    await knob.tap();
    await expectDay(page, knob);
  });

  test("it stands in the middle of the sign-in page's bar, also while the page waits", async ({
    page,
  }) => {
    // Until the server has said how one may sign in, the page is shorter than
    // the screen and its rows are stretched, the bar's too.
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const options = `**${apiPath(authRoutes.options.path)}`;
    await page.route(options, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/login");
    const knob = switchIn(page);
    await expectDay(page, knob);
    expect(await sizeOf(knob)).toBe("84 by 44");
    expect(await belowTheMiddle(page, knob)).toBeCloseTo(0, 0);

    answer();
    await expect(page.getByRole("list", { name: "Demo roles" })).toBeVisible();
    expect(await belowTheMiddle(page, knob)).toBeCloseTo(0, 0);
  });
});
