import type { Locator, Page } from "@playwright/test";
import {
  expect,
  expectNoAxeFaults,
  signInAs,
  test,
  untilQuiet,
  wordsAreCut,
} from "../src/index.js";

// Issue #728: where Spark's panel stands, and what stands beside its microphone.
// The shell's own boxes are the measure, on a laptop and on a phone, because
// jsdom has no layout and a height written down here would only repeat the CSS.

/** The place is told to the panel in whole pixels. */
const SAME = 1;
/** Between the top bar and the panel, and between the panel and the card at the foot. */
const UNDER = 8;
/** What the bar, the side menu and the panel keep to the window's edges. */
const BESIDE = 12;

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

const spark = (page: Page) => page.locator("[data-spark-panel]");
const bar = (page: Page) => page.getByRole("banner");
const press = (page: Page) =>
  page.getByRole("button", { name: "Spark", exact: true });

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Nothing is drawn there.");
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
}

/** The page of a role that has Spark, drawn and at rest. */
async function openPage(page: Page, address = "/") {
  await signInAs(page, "SUPPORT");
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

async function openSpark(page: Page) {
  await press(page).click();
  await expect(spark(page)).toBeVisible();
  await untilQuiet(page);
}

/** How far the panel is from where it should be, for a wait that ends when it is there. */
const off = async (page: Page, edge: "y" | "right" | "bottom", at: number) =>
  Math.abs((await boxOf(spark(page)))[edge] - at);

/**
 * A stand-in for the browser's speech recognition, which a test browser may not
 * have. It listens on this computer from a press until the next one, and hears
 * nothing.
 */
const canDictate = (page: Page) =>
  page.addInitScript(() => {
    class SpeechRecognition {
      static available = () => Promise.resolve("available");
      processLocally = false;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => this.onstart?.(), 20);
      }
      stop() {
        setTimeout(() => this.onend?.(), 20);
      }
      abort() {
        this.stop();
      }
    }
    Object.assign(window, { SpeechRecognition });
  });

/** Where the panel's left edge is in the moment it is put on the page. */
async function firstPlace(page: Page) {
  await page.evaluate(() => {
    const seen = window as unknown as { firstLeft?: number };
    const watch = new MutationObserver(() => {
      const panel = document.querySelector("[data-spark-panel]");
      if (!panel) return;
      watch.disconnect();
      seen.firstLeft = panel.getBoundingClientRect().left;
    });
    watch.observe(document.body, { childList: true, subtree: true });
  });
  await press(page).click();
  await expect(spark(page)).toBeVisible();
  return page.evaluate(
    () => (window as unknown as { firstLeft?: number }).firstLeft ?? NaN,
  );
}

test.describe("Spark's panel on a laptop", () => {
  test.use(LAPTOP);

  test("stands right under the top bar, level with the bar's end and the side menu's foot", async ({
    page,
  }) => {
    await openPage(page);
    await openSpark(page);
    const [panel, above, menu] = [
      await boxOf(spark(page)),
      await boxOf(bar(page)),
      await boxOf(page.locator("aside.dx-side")),
    ];
    expect(Math.abs(panel.y - above.bottom - UNDER)).toBeLessThanOrEqual(SAME);
    expect(Math.abs(panel.right - above.right)).toBeLessThanOrEqual(SAME);
    expect(Math.abs(panel.bottom - menu.bottom)).toBeLessThanOrEqual(SAME);
    expect(panel.width).toBe(420);
    // The bar stays in reach: its own button puts the panel away.
    await press(page).click();
    await expect(spark(page)).toBeHidden();
  });

  test("puts the hint of its button away at the press, and closing with the mouse does not bring it back", async ({
    page,
  }) => {
    // A quick hand presses before the hint is drawn: here the hint's code is
    // held back until after the press.
    let letItCome: () => void = () => undefined;
    const pressed = new Promise<void>((done) => {
      letItCome = done;
    });
    await page.route(/\/HintTipBody-/, async (route) => {
      await pressed;
      await route.continue();
    });
    await signInAs(page, "SUPPORT");
    const asked = page.waitForRequest(/\/HintTipBody-/);
    // The page does not end loading before its code does.
    await page.goto("/", { waitUntil: "commit" });
    await asked;
    await press(page).click();
    await expect(spark(page)).toBeVisible();
    letItCome();
    await untilQuiet(page);
    // Eight pixels of it would stand between the bar and the panel.
    const hint = page.locator("[data-slot=tooltip-content]");
    await expect(hint).toHaveCount(0);
    await spark(page).getByRole("button", { name: "Close Spark" }).click();
    await expect(spark(page)).toBeHidden();
    await expect(press(page)).toBeFocused();
    await expect(hint).toHaveCount(0);

    // A hand that rests there reads it, and the press puts it away too.
    await press(page).hover();
    await expect(hint).toBeVisible();
    await openSpark(page);
    await expect(hint).toHaveCount(0);
  });

  test("follows the strip of open records, which stays in reach above it", async ({
    page,
  }) => {
    await openPage(page, "/orders/SO-0001");
    await page.goto("/orders/SO-0002");
    const strip = page.getByRole("navigation", { name: "Open records" });
    await expect(strip).toBeVisible();
    await openSpark(page);
    const { bottom } = await boxOf(strip);
    expect(bottom).toBeGreaterThan((await boxOf(bar(page))).bottom + UNDER);
    await expect
      .poll(() => off(page, "y", bottom + UNDER))
      .toBeLessThanOrEqual(SAME);

    // One record left: the strip goes, and the panel takes its room.
    await strip.getByRole("button", { name: /^Close .*SO-0001/ }).click();
    await expect(strip).toHaveCount(0);
    const above = await boxOf(bar(page));
    await expect
      .poll(() => off(page, "y", above.bottom + UNDER))
      .toBeLessThanOrEqual(SAME);
  });

  test("maximised, goes from the bar's one end to its other and leaves the side menu free", async ({
    page,
  }) => {
    await openPage(page);
    await openSpark(page);
    await spark(page).getByRole("button", { name: "Maximise Spark" }).click();
    const above = await boxOf(bar(page));
    await expect
      .poll(async () => Math.abs((await boxOf(spark(page))).x - above.x))
      .toBeLessThanOrEqual(SAME);
    expect(await off(page, "right", above.right)).toBeLessThanOrEqual(SAME);
    // A press on the menu beside it goes to the menu, and the panel follows its new width.
    await page.getByRole("button", { name: "Collapse the panel" }).click();
    await expect
      .poll(async () => (await boxOf(bar(page))).x)
      .toBeLessThan(above.x);
    const wider = await boxOf(bar(page));
    await expect
      .poll(async () => Math.abs((await boxOf(spark(page))).x - wider.x))
      .toBeLessThanOrEqual(SAME);

    await spark(page)
      .getByRole("button", { name: "Restore Spark to its side panel" })
      .click();
    await expect.poll(async () => (await boxOf(spark(page))).width).toBe(420);
  });

  test("the orb is a small icon beside the name", async ({ page }) => {
    await openPage(page);
    await openSpark(page);
    const orb = spark(page).getByRole("img", { name: "Spark is ready" });
    const ball = await boxOf(orb.locator(".spark-orb-still"));
    const name = await boxOf(
      spark(page).getByRole("heading", { name: "Spark", exact: true }),
    );
    const state = await boxOf(spark(page).getByText("Ready", { exact: true }));
    expect(Math.abs(ball.width - 32)).toBeLessThanOrEqual(SAME);
    expect(name.x - ball.right).toBeGreaterThan(0);
    expect(name.x - ball.right).toBeLessThanOrEqual(16);
    // Its middle is the middle of the two lines beside it.
    expect(
      Math.abs(ball.y + ball.height / 2 - (name.y + state.bottom) / 2),
    ).toBeLessThanOrEqual(2);
  });

  test("is in its place from its first moment where a person asked for less motion", async ({
    page,
  }) => {
    await openPage(page);
    const first = await firstPlace(page);
    expect(Math.abs(first - (await boxOf(spark(page))).x)).toBeLessThanOrEqual(
      SAME,
    );
  });

  test.describe("with motion allowed", () => {
    test.use({ reducedMotion: "no-preference" });

    test("comes in from the window's edge, and ends where it belongs", async ({
      page,
    }) => {
      await openPage(page);
      expect(await firstPlace(page)).toBeGreaterThanOrEqual(
        LAPTOP.viewport.width,
      );
      const { right } = await boxOf(bar(page));
      await expect
        .poll(() => off(page, "right", right))
        .toBeLessThanOrEqual(SAME);
    });
  });
});

test.describe("Spark's panel on a phone", () => {
  test.use(PHONE);

  test("starts under the bar too, whose buttons stay in reach, and has nothing to maximise", async ({
    page,
  }) => {
    await openPage(page);
    await openSpark(page);
    const panel = await boxOf(spark(page));
    const above = await boxOf(bar(page));
    expect(Math.abs(panel.y - above.bottom - UNDER)).toBeLessThanOrEqual(SAME);
    expect(Math.abs(panel.x - BESIDE)).toBeLessThanOrEqual(SAME);
    expect(
      Math.abs(PHONE.viewport.width - panel.right - BESIDE),
    ).toBeLessThanOrEqual(SAME);
    expect(
      Math.abs(PHONE.viewport.height - panel.bottom - BESIDE),
    ).toBeLessThanOrEqual(SAME);
    await expect(
      spark(page).getByRole("button", { name: "Close Spark" }),
    ).toBeVisible();
    await expect(
      spark(page).getByRole("button", { name: "Maximise Spark" }),
    ).toHaveCount(0);
    await press(page).tap();
    await expect(spark(page)).toBeHidden();
  });
});

for (const [device, use] of [
  ["a laptop", LAPTOP],
  ["a phone", PHONE],
] as const) {
  test.describe(`The question of the first visit, on ${device}`, () => {
    test.use({ ...use, consent: "unset" });

    test("keeps its two buttons: the panel ends above it, and grows once it is answered", async ({
      page,
    }) => {
      await openPage(page);
      const card = page.getByTestId("consent-dock");
      const no = card.getByRole("button", { name: "No thanks" });
      await expect(no).toBeVisible();
      await openSpark(page);
      const { y } = await boxOf(card);
      await expect
        .poll(() => off(page, "bottom", y - UNDER))
        .toBeLessThanOrEqual(SAME);
      await no.click();
      await expect(card).toBeHidden();
      await expect
        .poll(() => off(page, "bottom", use.viewport.height - BESIDE))
        .toBeLessThanOrEqual(SAME);
    });
  });

  test.describe(`The microphone's row, on ${device}`, () => {
    test.use(use);

    test("has the language, the microphone and Send in one line, which keep their place", async ({
      page,
    }) => {
      await canDictate(page);
      await openPage(page);
      await openSpark(page);
      const question = spark(page).getByRole("textbox", { name: "Ask Spark" });
      const language = page.getByRole("combobox", {
        name: "Dictation language",
        includeHidden: true,
      });
      const microphone = spark(page).getByRole("button", {
        name: /^Dictate your question in/,
      });
      const send = spark(page).getByRole("button", { name: "Send question" });
      const least = use === PHONE ? 44 : 36;

      await expect(language).toBeVisible();
      const [words, one, two, three] = [
        await boxOf(question),
        await boxOf(language),
        await boxOf(microphone),
        await boxOf(send),
      ];
      const middle = (box: typeof one) => box.y + box.height / 2;
      expect(Math.abs(middle(one) - middle(two))).toBeLessThanOrEqual(SAME);
      expect(Math.abs(middle(two) - middle(three))).toBeLessThanOrEqual(SAME);
      expect(two.x - one.right).toBeGreaterThanOrEqual(0);
      expect(three.x - two.right).toBeGreaterThanOrEqual(0);
      // Beside one another, not spread out: less than a button apart.
      expect(three.x - one.right).toBeLessThan(least * 2);
      // The words of the question have the line above to themselves.
      expect(words.bottom).toBeLessThanOrEqual(one.y + SAME);
      expect(Math.abs(words.right - three.right)).toBeLessThanOrEqual(SAME);
      for (const { height } of [one, two, three]) {
        expect(height).toBeGreaterThanOrEqual(least - 0.5);
      }

      const widths: number[] = [];
      for (const name of ["Bahasa Melayu", "中文", "English"]) {
        await language.click();
        const list = page.locator("[data-slot=select-content]");
        await expect(list.getByRole("option")).toHaveCount(5);
        await expect
          .poll(async () => {
            const { y, bottom } = await boxOf(list);
            return y >= 0 && bottom <= use.viewport.height;
          })
          .toBe(true);
        await list.getByRole("option", { name, exact: true }).click();
        await expect(language).toHaveText(name);
        expect(
          await wordsAreCut(language.getByText(name)),
          `${name} is cut`,
        ).toBe(false);
        expect(await boxOf(microphone)).toEqual(two);
        expect(await boxOf(send)).toEqual(three);
        widths.push((await boxOf(language)).width);
      }
      // As wide as its choice: a short name leaves no gap before the microphone.
      expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(40);

      // A press on it starts the listening and the next one ends it: whatever
      // is said meanwhile, the button stays under the finger.
      const listening = spark(page).getByText(/^Listening on this computer/);
      await microphone.click();
      await expect(listening).toBeVisible();
      expect(await boxOf(microphone)).toEqual(two);
      expect(await boxOf(send)).toEqual(three);
      expect((await boxOf(listening)).bottom).toBeLessThanOrEqual(words.y);
      await microphone.click();
      await expect(listening).toBeHidden();
      expect(await boxOf(microphone)).toEqual(two);
    });
  });
}

test.describe("The accessibility rules", () => {
  test.use(LAPTOP);

  for (const scheme of ["light", "dark"] as const) {
    test(`hold in Spark's panel with an answer and with the conversations before it, in ${scheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await canDictate(page);
      // Its own sign-in, so the question counts against no other test's minute.
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto("/");
      await openSpark(page);
      await spark(page)
        .getByRole("textbox", { name: "Ask Spark" })
        .fill("How many HP monitors do we have?");
      await page.keyboard.press("Enter");
      const source = spark(page).getByRole("link", { name: /^Item I-0025/ });
      await expect(source).toBeVisible();
      await untilQuiet(page);
      await expectNoAxeFaults(page, "[data-spark-panel]", source);

      await spark(page)
        .getByRole("button", { name: "New conversation" })
        .click();
      const before = spark(page).getByRole("region", { name: "Recent" });
      await expect(before.getByRole("button").first()).toBeVisible();
      await untilQuiet(page);
      await expectNoAxeFaults(
        page,
        "[data-spark-panel]",
        before.getByRole("button").first(),
      );
      await expectNoAxeFaults(
        page,
        "[data-spark-panel]",
        spark(page).getByRole("button", {
          name: "Which of my documents need checking?",
        }),
      );
    });
  }
});
