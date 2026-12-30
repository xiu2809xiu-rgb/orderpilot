import type { Locator, Page } from "@playwright/test";
import {
  changeDraft,
  expect,
  signInAs,
  storeNewDraft,
  test,
  untilQuiet,
} from "../src/index.js";

// Issue #729: a button that stores something shows a ring while it works and a
// tick once it is done. It keeps its colour and its words, and nothing moves.

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

/** A button at one moment, and where it and the ones beside it stand in their bar or form. */
interface Look {
  state: string;
  words: string;
  places: string;
}

/** Notes what a button looks like now, and each time its state changes, before it is drawn. */
const noteLooks = (button: Locator) =>
  button.evaluateHandle((element) => {
    const together = element.closest("[role=group], form") ?? element;
    const looks: Look[] = [];
    const note = () => {
      const all = [...together.querySelectorAll("button")];
      // The bar itself moves when the page scrolls.
      const from = together.getBoundingClientRect();
      looks.push({
        state: element.dataset.progress ?? "at rest",
        words: element.textContent,
        places: all
          .map((one) => one.getBoundingClientRect())
          .map(({ x, y, width, height }) =>
            [x - from.x, y - from.y, width, height]
              .map((edge) => edge.toFixed(1))
              .join(" "),
          )
          .join(", "),
      });
    };
    note();
    new MutationObserver(note).observe(element, {
      attributeFilter: ["data-progress"],
    });
    return { looks, note };
  });

/** Waits until the button and the ones beside it have the look they are going to. */
const settled = (button: Locator) =>
  button.evaluate(async (element) => {
    const together = element.closest("[role=group], form") ?? element;
    const moves = together.getAnimations({ subtree: true });
    await Promise.allSettled(moves.map((move) => move.finished));
  });

/** What was noted, and one more look once nothing is on its way. */
async function looksOf(
  button: Locator,
  noted: Awaited<ReturnType<typeof noteLooks>>,
) {
  await settled(button);
  return noted.evaluate(({ looks, note }) => {
    note();
    return looks;
  });
}

/** Holds the server's answer to a change until the test lets it go. */
async function holdAnswer(
  page: Page,
  method: string,
  address: string,
  answer?: unknown,
): Promise<() => void> {
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(address, async (asked) => {
    if (asked.request().method() === method) await held;
    if (answer === undefined) await asked.continue();
    else await asked.fulfill({ status: 201, json: answer });
  });
  return letGo;
}

const coloursOf = (button: Locator) =>
  button.evaluate((element) => {
    const { backgroundColor, color, opacity } = getComputedStyle(element);
    return `${backgroundColor} ${color} ${opacity}`;
  });

/**
 * The names of the movements that a mark and what is in it are given. Not what
 * runs at this moment: with less motion a change of colour is cut to 0.01 ms, and
 * for one picture that too counts as running.
 */
const movesOf = (mark: Locator) =>
  mark.evaluate((element) =>
    [element, ...element.querySelectorAll("*")]
      .map((one) => getComputedStyle(one).animationName)
      .filter((name) => name !== "none"),
  );

const saveOf = (page: Page) =>
  page.getByRole("button", { name: "Save", exact: true });

/** Opens a new draft as Support. */
async function openDraft(page: Page) {
  const draft = await storeNewDraft();
  await signInAs(page, "SUPPORT");
  await page.goto(`/orders/${draft.orderNo}`);
  await untilQuiet(page);
  return draft;
}

/** Changes the order, so that there is something to save. */
const changeQuantity = (page: Page) =>
  page.getByRole("textbox", { name: "Quantity, line 1" }).fill("3");

/** The height at which the middle of something stands. */
async function middleOf(part: Locator) {
  const box = await part.boundingBox();
  if (!box) throw new Error("It is not on the page");
  return box.y + box.height / 2;
}

for (const { name, size } of [
  { name: "a laptop", size: LAPTOP },
  { name: "a phone", size: PHONE },
]) {
  test.describe(`On ${name}`, () => {
    test.use({ ...size, reducedMotion: "no-preference" });

    test("Save shows a ring while it works, then a tick, and nothing moves", async ({
      page,
    }) => {
      const { orderNo } = await openDraft(page);
      const save = saveOf(page);
      const submit = page.getByRole("button", { name: "Submit order" });
      // Nothing is changed yet, so submitting is what comes next, not saving.
      const looks = await noteLooks(save);
      await changeQuantity(page);
      // Now it is the other way round, and at once.
      await expect(submit).toHaveAttribute("aria-disabled", "true");
      await expect(submit).toHaveCSS("transition-delay", "0s");
      await settled(save);
      const colours = await coloursOf(save);
      const letGo = await holdAnswer(page, "PATCH", `**/orders/${orderNo}`);

      // By keyboard, so that no pointer rests on the button and tints it.
      await save.press("Enter");
      const ring = save.locator(".pg-mark svg");
      await expect(ring).toBeVisible();
      expect(await movesOf(ring)).toEqual(["spin"]);
      // A button that waits for it turns grey only after a moment.
      await expect(submit).toHaveCSS("transition-delay", "0.3s");
      // It is said too, once it takes a moment, and it has the colour it had.
      await expect(
        page.locator("[aria-live]").filter({ hasText: "Working on it" }),
      ).toHaveCount(1);
      expect(await coloursOf(save)).toBe(colours);

      letGo();
      const message = page.getByText(`Order ${orderNo} saved`);
      await expect(message).toBeVisible();
      const close = page.getByRole("button", { name: "Close message" });
      expect(
        Math.abs((await middleOf(message)) - (await middleOf(close))),
      ).toBeLessThanOrEqual(1);
      await expect(save).not.toHaveAttribute("data-progress");
      const seen = await looksOf(save, looks);
      expect(seen.map((look) => look.state)).toEqual([
        "at rest",
        "working",
        "done",
        "at rest",
        "at rest",
      ]);
      expect([...new Set(seen.map((look) => look.places))]).toHaveLength(1);
      expect([...new Set(seen.map((look) => look.words))]).toEqual(["Save"]);
      await expect(save).toBeFocused();
    });

    test("Confirm payment has no icon, so the ring stands in the middle of it", async ({
      page,
    }) => {
      await signInAs(page, "FINANCE");
      await page.goto("/workflows/orders/SO-0004");
      await page.getByLabel("Amount (USD)").fill("1250.00");
      await page.getByLabel("Bank reference").fill("TT-1");
      await page.getByLabel("Paid on").fill("2026-11-02");
      await untilQuiet(page);
      const confirm = page.getByRole("button", { name: "Confirm payment" });
      // A sample's payment is never stored: the answer is this test's own.
      const letGo = await holdAnswer(
        page,
        "POST",
        "**/orders/SO-0004/payments",
        {
          data: { paymentId: "00000000-0000-4000-8000-0000000000b1" },
        },
      );
      const looks = await noteLooks(confirm);
      await confirm.press("Enter");
      const mark = confirm.locator(".pg-mark svg");
      await expect(mark).toBeVisible();
      const [ring, button] = await Promise.all([
        mark.locator("xpath=..").boundingBox(),
        confirm.boundingBox(),
      ]);
      expect(ring).toEqual(button);
      // The words are there for the button's width and name, and are not seen.
      await expect(confirm).toHaveCSS(
        "-webkit-text-fill-color",
        "rgba(0, 0, 0, 0)",
      );
      letGo();
      await expect(confirm.locator(".pg-tick")).toBeVisible();
      await expect(confirm).not.toHaveAttribute("data-progress");
      const seen = await looksOf(confirm, looks);
      expect(seen.map((look) => look.state)).toEqual([
        "at rest",
        "working",
        "done",
        "at rest",
        "at rest",
      ]);
      expect([...new Set(seen.map((look) => look.places))]).toHaveLength(1);
    });
  });
}

test("A save that is refused shows no tick, and the button can be pressed again", async ({
  page,
}) => {
  const draft = await openDraft(page);
  await changeQuantity(page);
  const save = saveOf(page);
  const looks = await noteLooks(save);
  // A colleague is quicker, so the server refuses what this page still holds.
  await changeDraft("PRODUCT_MANAGER", draft, "7");
  await save.press("Enter");
  await expect(page.getByRole("alert").first()).toBeVisible();
  const seen = await looksOf(save, looks);
  expect(seen.map((look) => look.state)).toEqual([
    "at rest",
    "working",
    "at rest",
    "at rest",
  ]);
  await expect(save).toBeEnabled();
});

test("With less motion the ring stands still and the tick is there at once", async ({
  page,
}) => {
  const { orderNo } = await openDraft(page);
  await changeQuantity(page);
  const save = saveOf(page);
  const letGo = await holdAnswer(page, "PATCH", `**/orders/${orderNo}`);
  await save.press("Enter");
  const mark = save.locator(".pg-mark");
  await expect(mark.locator("svg")).toBeVisible();
  expect(await movesOf(mark)).toEqual([]);
  letGo();
  await expect(save.locator(".pg-tick")).toBeVisible();
  expect(await movesOf(mark)).toEqual([]);
});
