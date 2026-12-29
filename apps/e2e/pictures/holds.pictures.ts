import type { Locator, Page } from "@playwright/test";
import { DEMO_PERSONAS } from "@orderpilot/shared";
import {
  APART_MS,
  expect,
  holdButton,
  holdNewOrderForStock,
  sendPiOfNewOrder,
  signInAs,
  storeNewDraft,
  storeOrder,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// The six steps that are hard to undo (#729, ADR 0124), each with its button
// that is held to confirm. The first one is shown in every stage of a hold, the
// others as a person finds them. None of them is confirmed here.

/** How long a hold takes, in milliseconds (apps/web, useHold.ts). */
const HOLD_MS = 1_000;

const WHY = "The customer sent the same order twice";

/** Asks for a step, and gives its button once the page is quiet. */
async function askFor(
  page: Page,
  part: Page | Locator,
  { opener, words }: { opener: string; words: string },
): Promise<Locator> {
  await untilQuiet(page);
  await page.getByRole("button", { name: opener, exact: true }).click();
  const button = await holdButton(part, words);
  await page.mouse.move(1, 1);
  return button;
}

/** Holds the button until its fill is this far, and leaves both there. */
async function holdUntil(button: Locator, ms: number) {
  await button.hover();
  await button.page().mouse.down();
  await expect(button).toHaveAttribute("data-hold", "holding");
  await button.locator(".hold-fill").evaluate((fill, time) => {
    for (const run of fill.getAnimations()) {
      run.pause();
      run.currentTime = time;
    }
  }, ms);
  // The light of the press goes out first.
  await button.page().waitForTimeout(700);
}

/** Lets go beside the button, which takes the press back. */
async function letGoBeside(button: Locator, words: string) {
  const page = button.page();
  await page.mouse.move(1, 1);
  await page.mouse.up();
  await expect(button).toHaveAccessibleName(words);
}

for (const { width, height, phone } of [
  { width: 1440, height: 900, phone: false },
  { width: 390, height: 844, phone: true },
]) {
  const at = String(width);
  test.describe(`at ${at}`, () => {
    test.use({
      viewport: { width, height },
      deviceScaleFactor: phone ? 2 : 1,
      hasTouch: phone,
      isMobile: phone,
    });

    test.describe("with motion on", () => {
      test.use({ reducedMotion: "no-preference", deviceScaleFactor: 2 });

      test("Voiding a draft, in every stage", async ({ page, picture }) => {
        // The hold never ends by itself, so that a picture can be taken of it.
        await page.addInitScript((hold) => {
          const later = window.setTimeout.bind(window);
          window.setTimeout = ((run: () => void, wait?: number) =>
            later(run, wait === hold ? 600_000 : wait)) as typeof setTimeout;
        }, HOLD_MS);
        const { orderNo } = await storeNewDraft();
        await signInAs(page, "SUPPORT");
        await page.goto(`/orders/${orderNo}`);
        const dialog = page.getByRole("dialog");
        const words = "Hold to void order";
        const button = await askFor(page, dialog, { opener: "Void", words });
        await dialog.getByRole("textbox", { name: /Reason/ }).fill(WHY);
        await picture(`hold-void-${at}`);

        await holdUntil(button, 600);
        await picture(`hold-void-${at}-1-held`, dialog, { held: true });
        await letGoBeside(button, words);

        await button.click();
        await expect(button).toHaveAttribute("data-hold", "once");
        await page.mouse.move(1, 1);
        await page.waitForTimeout(700);
        await picture(`hold-void-${at}-2-pressed-once`, dialog);

        await page.waitForTimeout(APART_MS);
        await button.hover();
        await page.mouse.down();
        await expect(button).toHaveAccessibleName("Let go to confirm");
        await page.waitForTimeout(700);
        await picture(`hold-void-${at}-3-let-go`, dialog);
        await letGoBeside(button, words);
      });
    });

    test("Cancelling an order that is held for stock", async ({
      page,
      picture,
    }) => {
      const orderNo = await holdNewOrderForStock();
      await signInAs(page, "SUPPORT");
      await page.goto(`/workflows/orders/${orderNo}`);
      const dialog = page.getByRole("dialog");
      await askFor(page, dialog, {
        opener: "Cancel order",
        words: "Hold to cancel the order",
      });
      await dialog
        .getByLabel("Why is it cancelled?")
        .fill("The customer will not wait");
      await picture(`hold-cancel-${at}`, dialog);
    });

    test("Reversing a proforma invoice", async ({ page, picture }) => {
      const orderNo = await sendPiOfNewOrder();
      await signInAs(page, "SUPPORT");
      await page.goto(`/workflows/orders/${orderNo}`);
      const main = page.getByRole("main");
      const button = await askFor(page, main, {
        opener: "Reverse and reissue",
        words: "Hold to send issue 2",
      });
      await main.getByLabel("Why it is reversed").fill("The price was wrong");
      await button.scrollIntoViewIfNeeded();
      await picture(`hold-reissue-${at}`);
    });

    test("Deleting an upload", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT", { fresh: true });
      await storeOrder(page);
      const dialog = page.getByRole("dialog");
      await askFor(page, dialog, {
        opener: "Delete upload",
        words: "Hold to delete",
      });
      await picture(`hold-delete-${at}`, dialog);
    });

    test("Resetting somebody's two-step", async ({ page, picture }) => {
      // Said by the picture alone: nobody's two-step is touched.
      await page.route("**/api/v1/users?*", async (asked) => {
        const answer = await asked.fetch();
        const list = (await answer.json()) as {
          data: { displayName: string; twoStepOn: boolean | null }[];
        };
        for (const user of list.data)
          user.twoStepOn = user.displayName === DEMO_PERSONAS.LOGISTICS;
        await asked.fulfill({ response: answer, json: list });
      });
      await signInAs(page, "SYSTEM_ADMIN");
      await page.goto("/governance?tab=users");
      const dialog = page.getByRole("dialog");
      await askFor(page, dialog, {
        opener: `Reset two-step for ${DEMO_PERSONAS.LOGISTICS}`,
        words: "Hold to reset two-step",
      });
      await picture(`hold-two-step-${at}`, dialog);
    });

    test("Replacing a role's rights by a copy", async ({ page, picture }) => {
      await signInAs(page, "SYSTEM_ADMIN", { by: "password" });
      await page.goto("/governance");
      await untilQuiet(page);
      await page.getByRole("button", { name: "Copy a role" }).click();
      const dialog = page.getByRole("dialog");
      for (const [field, role] of [
        ["Copy from", "Finance"],
        ["Copy to", "Logistics"],
      ] as const) {
        await dialog.getByLabel(field).click();
        await page.getByRole("option", { name: role }).click();
      }
      await askFor(page, dialog, {
        opener: "Copy",
        words: "Hold to copy and replace",
      });
      await picture(`hold-copy-${at}`, dialog);
    });
  });
}
