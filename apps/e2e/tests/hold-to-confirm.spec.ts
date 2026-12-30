import type { Locator, Page } from "@playwright/test";
import {
  APART_MS,
  callAs,
  expect,
  expectNoAxeFaults,
  holdButton,
  holdDown,
  holdNewOrderForStock,
  sendPiOfNewOrder,
  signInAs,
  stagesOf,
  storeNewDraft,
  test,
  untilQuiet,
  watchHoldFill,
} from "../src/index.js";

// Issue #729, the last piece (ADR 0124): a step that is hard to undo is
// confirmed by a button that is held for a second, or pressed twice. The button
// itself is tried on the kit sheet, where confirming changes nothing, and then
// the steps on records of their own. An upload is deleted in
// document-delete.spec.ts. In governance.spec.ts the reset of somebody's two-step
// is pressed once and left, because it would end every session of theirs.

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

const REST = "Hold to void draft";
const AGAIN = "Press again to confirm";
const LET_GO = "Let go to confirm";

/** The message of the kit sheet, once for each time that it was confirmed. */
const confirmed = (page: Page) =>
  page.getByText("Confirmed. This page has no draft, so nothing was voided.");

async function openKitSheet(page: Page): Promise<Locator> {
  await signInAs(page, "SUPPORT");
  await page.goto("/gallery/kit");
  const button = await holdButton(page, REST);
  await untilQuiet(page);
  await button.scrollIntoViewIfNeeded();
  return button;
}

/** What the page asks the server to change. Reading and measuring are not among it. */
function writesOf(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === "GET" || /auth|analytics/.test(pathname)) return;
    writes.push(`${request.method()} ${pathname.replace("/api/v1", "")}`);
  });
  return writes;
}

/** Moves a finger on the screen. The mouse of a phone's page is not one. */
async function fingerOn(page: Page, button: Locator) {
  const box = await button.boundingBox();
  if (!box) throw new Error("The button is not drawn.");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const screen = await page.context().newCDPSession(page);
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd",
    touchPoints: { x: number; y: number }[],
  ) => screen.send("Input.dispatchTouchEvent", { type, touchPoints });
  return {
    down: () => send("touchStart", [{ x, y }]),
    /** From the middle of the button, in px. */
    move: (right: number, below: number) =>
      send("touchMove", [{ x: x + right, y: y + below }]),
    up: () => send("touchEnd", []),
  };
}

test.describe("The button that is held, with a mouse and a keyboard", () => {
  test.use(LAPTOP);

  test("confirms when it is let go of after a second, and says so before", async ({
    page,
  }) => {
    const button = await openKitSheet(page);
    const stages = await stagesOf(button);
    await button.hover();
    await page.mouse.down();
    await expect(button).toHaveAccessibleName(LET_GO);
    await expect(confirmed(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(confirmed(page)).toHaveCount(1);
    await expect(button).toHaveAccessibleName(REST);
    // The click that the browser makes of it is not another press.
    expect(await stages()).toEqual(["holding", "full", "rest"]);
  });

  test("asks again after one press, and is confirmed by the next", async ({
    page,
  }) => {
    const button = await openKitSheet(page);
    const stages = await stagesOf(button);
    await button.click();
    await expect(button).toHaveAccessibleName(AGAIN);
    // Whoever reads slowly has the time.
    await page.waitForTimeout(3_000);
    await expect(button).toHaveAccessibleName(AGAIN);
    await expect(confirmed(page)).toHaveCount(0);
    await button.click();
    await expect(confirmed(page)).toHaveCount(1);
    await expect(button).toHaveAccessibleName(REST);
    expect(await stages()).toEqual(["holding", "once", "full", "rest"]);
  });

  test("takes a double-click for one press", async ({ page }) => {
    const button = await openKitSheet(page);
    // With no time between its presses it would be one press for any button.
    await button.dblclick({ delay: 80 });
    await expect(button).toHaveAccessibleName(AGAIN);
    await expect(confirmed(page)).toHaveCount(0);
  });

  test("takes it back when the mouse slides off", async ({ page }) => {
    const button = await openKitSheet(page);
    await button.hover();
    await page.mouse.down();
    await expect(button).toHaveAccessibleName(LET_GO);
    await page.mouse.move(1, 1);
    await expect(button).toHaveAccessibleName(REST);
    await button.hover();
    await page.mouse.up();
    await expect(button).toHaveAccessibleName(REST);
    await expect(confirmed(page)).toHaveCount(0);
  });

  test("does the same for Space and Enter, held or pressed twice", async ({
    page,
  }) => {
    for (const key of ["Space", "Enter"]) {
      const button = await openKitSheet(page);
      await button.focus();
      await page.keyboard.down(key);
      // A key that stays down repeats itself.
      await page.keyboard.down(key);
      await expect(button).toHaveAccessibleName(LET_GO);
      await expect(confirmed(page)).toHaveCount(0);
      await page.keyboard.up(key);
      await expect(confirmed(page)).toHaveCount(1);

      await expect(button).toHaveAccessibleName(REST);
      await page.waitForTimeout(APART_MS);
      await page.keyboard.press(key);
      await expect(button).toHaveAccessibleName(AGAIN);
      await expect(confirmed(page)).toHaveCount(1);
      await page.waitForTimeout(APART_MS);
      await page.keyboard.press(key);
      await expect(confirmed(page)).toHaveCount(2);

      // The first press goes when the focus does.
      await expect(button).toHaveAccessibleName(REST);
      await page.waitForTimeout(APART_MS);
      await page.keyboard.press(key);
      await expect(button).toHaveAccessibleName(AGAIN);
      await page.keyboard.press("Tab");
      await expect(button).toHaveAccessibleName(REST);
    }
  });

  test("keeps its size, whatever it says", async ({ page }) => {
    const button = await openKitSheet(page);
    const size = async () => {
      const box = await button.boundingBox();
      return box && [box.width, box.height].map((px) => px.toFixed(1));
    };
    const atRest = await size();
    await button.click();
    await expect(button).toHaveAccessibleName(AGAIN);
    expect(await size()).toEqual(atRest);
    await page.waitForTimeout(APART_MS);
    await page.mouse.down();
    await expect(button).toHaveAccessibleName(LET_GO);
    expect(await size()).toEqual(atRest);
    await page.mouse.up();
  });

  test("is a tint for as long as it is held with less motion", async ({
    page,
  }) => {
    const button = await openKitSheet(page);
    const frames = await watchHoldFill(button);
    await holdDown(button);
    await expect(confirmed(page)).toHaveCount(1);
    const seen = await frames();
    const held = seen.filter(({ stage }) => stage === "holding");
    expect(held.length).toBeGreaterThan(5);
    for (const { covers, opacity } of held) {
      expect(covers).toBe(1);
      expect(opacity).toBe(0.5);
    }
    expect(seen.at(-1)).toMatchObject({ covers: 1, opacity: 1 });
  });

  test("fills a bar at its foot in a contrast theme, where a tint is lost", async ({
    page,
  }) => {
    await page.emulateMedia({ forcedColors: "active" });
    const button = await openKitSheet(page);
    await button.click();
    await expect(button).toHaveAccessibleName(AGAIN);
    const { ground, bar, high, wide } = await button.evaluate((el) => {
      const fill = el.querySelector(".hold-fill");
      if (!fill) throw new Error("The button has no fill.");
      const { width, height } = fill.getBoundingClientRect();
      return {
        ground: getComputedStyle(el).backgroundColor,
        bar: getComputedStyle(fill).backgroundColor,
        high: height,
        wide: width / el.getBoundingClientRect().width,
      };
    });
    const rgb = (colour: string) => colour.match(/[\d.]+/g)?.slice(0, 3);
    // A solid colour has three numbers, and one that is seen through has a fourth.
    expect(bar).toMatch(/^rgb\(/);
    expect(rgb(bar)).not.toEqual(rgb(ground));
    expect(high).toBe(4);
    expect(wide).toBeCloseTo(0.5, 2);
  });
});

test.describe("The same button with motion on", () => {
  test.use({ ...LAPTOP, reducedMotion: "no-preference" });

  test("fills up evenly for the second that it is held", async ({ page }) => {
    const button = await openKitSheet(page);
    const frames = await watchHoldFill(button);
    await holdDown(button);
    await expect(confirmed(page)).toHaveCount(1);
    const held = (await frames()).filter(({ stage }) => stage === "holding");
    expect(held.length).toBeGreaterThan(5);
    const [first] = held;
    const last = held.at(-1);
    if (!first || !last) throw new Error("No frame was seen.");
    expect(first.covers).toBeLessThan(0.1);
    expect(last.covers).toBeGreaterThan(0.75);
    for (const { at, covers, opacity } of held) {
      const passed = (at - first.at) / 1_000;
      expect(Math.abs(covers - first.covers - passed)).toBeLessThan(0.1);
      expect(opacity).toBe(1);
    }
  });
});

test.describe("The button that is held, under a finger", () => {
  test.use(PHONE);

  test("confirms when the finger lifts, and the page does not move with it", async ({
    page,
  }) => {
    const button = await openKitSheet(page);
    const top = () => page.locator("main").evaluate((el) => el.scrollTop);
    const before = await top();
    const finger = await fingerOn(page, button);
    await finger.down();
    // Further than a page waits for before it scrolls, and still on the button.
    await finger.move(10, 18);
    await finger.move(-10, -18);
    await expect(button).toHaveAccessibleName(LET_GO);
    await expect(confirmed(page)).toHaveCount(0);
    await finger.up();
    await expect(confirmed(page)).toHaveCount(1);
    expect(await top()).toBe(before);
  });

  test("takes it back when the finger slides off", async ({ page }) => {
    const button = await openKitSheet(page);
    const finger = await fingerOn(page, button);
    await finger.down();
    await expect(button).toHaveAccessibleName(LET_GO);
    await finger.move(0, 80);
    await expect(button).toHaveAccessibleName(REST);
    await finger.up();
    await expect(button).toHaveAccessibleName(REST);
    await expect(confirmed(page)).toHaveCount(0);
  });

  test("asks again after a tap, and is confirmed by the next", async ({
    page,
  }) => {
    const button = await openKitSheet(page);
    await button.tap();
    await expect(button).toHaveAccessibleName(AGAIN);
    await page.waitForTimeout(APART_MS);
    await expect(confirmed(page)).toHaveCount(0);
    await button.tap();
    await expect(confirmed(page)).toHaveCount(1);
  });
});

const DIALOG = "[role='dialog']";

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`Voiding a draft in the ${colorScheme} theme`, () => {
    test.use({ ...LAPTOP, colorScheme });

    test("needs no mouse, and Ctrl+Enter is only the first press", async ({
      page,
    }) => {
      const { orderNo } = await storeNewDraft();
      await signInAs(page, "SUPPORT");
      await page.goto(`/orders/${orderNo}`);
      await page.getByRole("button", { name: "Void", exact: true }).focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      const button = await holdButton(dialog, "Hold to void order");
      const reason = dialog.getByRole("textbox", { name: /Reason/ });
      const writes = writesOf(page);

      await expect(reason).toBeFocused();
      await page.keyboard.press("Control+Enter");
      await expect(dialog.getByText("Enter a reason")).toBeVisible();
      await expect(reason).toBeFocused();
      await page.keyboard.type("Entered twice");
      await expectNoAxeFaults(page, DIALOG);

      await page.keyboard.press("Control+Enter");
      await expect(button).toBeFocused();
      await expect(button).toHaveAccessibleName(AGAIN);
      await expectNoAxeFaults(page, DIALOG);
      expect(writes).toEqual([]);

      await page.waitForTimeout(APART_MS);
      await page.keyboard.down("Enter");
      await expect(button).toHaveAccessibleName(LET_GO);
      await expectNoAxeFaults(page, DIALOG);
      expect(writes).toEqual([]);
      await page.keyboard.up("Enter");
      await expect(page.getByText(`Order ${orderNo} voided`)).toBeVisible();
      expect(writes).toEqual([`POST /orders/${orderNo}/void`]);
    });
  });
}

test.describe("The steps on a phone", () => {
  test.use(PHONE);

  /** The step takes a reason and two taps, and the first tap sends nothing. */
  async function confirmWithTwoTaps(
    page: Page,
    inside: string,
    { words, why }: { words: string; why: string },
  ): Promise<string[]> {
    const part = page.locator(inside);
    const button = await holdButton(part, words);
    const writes = writesOf(page);
    await part.getByLabel(why).fill("The customer asked for it");
    await button.tap();
    await expect(button).toHaveAccessibleName(AGAIN);
    await expectNoAxeFaults(page, inside);
    await page.waitForTimeout(APART_MS);
    expect(writes).toEqual([]);
    await button.tap();
    return writes;
  }

  test("cancels an order that is held for stock", async ({ page }) => {
    const orderNo = await holdNewOrderForStock();
    await signInAs(page, "SUPPORT");
    await page.goto(`/workflows/orders/${orderNo}`);
    await page.getByRole("button", { name: "Cancel order" }).tap();
    const writes = await confirmWithTwoTaps(page, DIALOG, {
      words: "Hold to cancel the order",
      why: "Why is it cancelled?",
    });
    await expect(
      page.getByRole("region", { name: /^Cancelled on / }),
    ).toBeVisible();
    expect(writes).toEqual([`POST /workflows/orders/${orderNo}/cancel`]);
  });

  test("sends a proforma invoice again", async ({ page }) => {
    const orderNo = await sendPiOfNewOrder();
    await signInAs(page, "SUPPORT");
    await page.goto(`/workflows/orders/${orderNo}`);
    await page.getByRole("button", { name: "Reverse and reissue" }).tap();
    const writes = await confirmWithTwoTaps(page, "main", {
      words: "Hold to send issue 2",
      why: "Why it is reversed",
    });
    await expect(page.getByText(/reissued as issue 2$/)).toBeVisible();
    expect(writes).toEqual([`POST /workflows/orders/${orderNo}/pi/reissue`]);
  });
});

test.describe("Replacing a role's rights by a copy", () => {
  test.use(LAPTOP);

  test("changes nothing with one press", async ({ page }) => {
    const rights = () => callAs("SYSTEM_ADMIN", "GET", "/governance/matrix");
    const before = (await rights()).body;
    await signInAs(page, "SYSTEM_ADMIN", { by: "password" });
    await page.goto("/governance");
    await page.getByRole("button", { name: "Copy a role" }).click();
    const dialog = page.getByRole("dialog");
    for (const [field, role] of [
      ["Copy from", "Finance"],
      ["Copy to", "Logistics"],
    ] as const) {
      await dialog.getByLabel(field).click();
      await page.getByRole("option", { name: role }).click();
    }
    await dialog.getByRole("button", { name: "Copy", exact: true }).click();
    const button = await holdButton(dialog, "Hold to copy and replace");
    await button.click();
    await expect(button).toHaveAccessibleName(AGAIN);
    await expectNoAxeFaults(page, DIALOG, button);
    await dialog.getByRole("button", { name: "Back" }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect((await rights()).body).toEqual(before);
  });
});
