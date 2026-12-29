import AxeBuilder from "@axe-core/playwright";
import { chromium, type Locator, type Page } from "@playwright/test";
import {
  BASE_URL,
  expect,
  expectNoButton,
  expectRefused,
  signInAs,
  test,
  WCAG_TAGS,
} from "../src/index.js";

// Spark's answers, then the orb. The answers run on the mock provider, CI's
// default, which asks the stock tool for the HP monitor question and says what
// the tool returned. The orb: CI runs headless Chromium with no GPU, on data without the
// demo storyline, so this asserts only what holds there: an orb is on the
// screen at once whatever draws it, and reduced motion gives the still orb with
// no GPU work. The measured figures (how long the GPU orb takes, how much idle
// moves) are in the pull request, from a browser with a real GPU.

async function openSpark(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Spark", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spark" });
  await expect(dialog).toBeVisible();
  return dialog.getByRole("img", { name: "Spark is ready" });
}

/** The orb is a drawn thing or the CSS orb: never an empty holder. */
function whatIsDrawn(orb: Locator): Locator {
  return orb.locator('.spark-orb-still, [data-ready="true"]');
}

test.describe("The Spark orb with motion allowed", () => {
  test.use({ reducedMotion: "no-preference" });

  test("is on the screen as soon as the panel opens, on every open", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const orb = await openSpark(page);
    await expect(orb).toBeVisible();
    // Said by the holder, so a test and a person's tools can tell which it is.
    await expect(orb).toHaveAttribute("data-showing", /^(css|webgpu|webgl)$/);
    await expect(whatIsDrawn(orb).first()).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Spark" })).toBeHidden();
    const again = await openSpark(page);
    await expect(again).toBeVisible();
    await expect(whatIsDrawn(again).first()).toBeVisible();
  });
});

test.describe("The Spark orb where neither WebGPU nor WebGL works", () => {
  // Launch arguments cannot be set for one group of tests, so this one
  // starts its own browser, without a GPU and without WebGL.
  test("shows the CSS orb, and the light in it moves", async () => {
    const browser = await chromium.launch({
      args: ["--disable-gpu", "--disable-webgl", "--disable-3d-apis"],
    });
    try {
      const context = await browser.newContext({
        baseURL: BASE_URL,
        reducedMotion: "no-preference",
        viewport: { width: 1440, height: 900 },
      });
      const page = await context.newPage();
      await page.addInitScript(() => {
        localStorage.setItem("op.analytics.consent", "denied");
      });
      await signInAs(page, "SUPPORT");
      await page.goto("/");
      const orb = await openSpark(page);
      await expect(orb).toHaveAttribute("data-engine", "still");
      await expect(orb).toHaveAttribute("data-showing", "css");
      const css = orb.locator(".spark-orb-still");
      await expect(css).toBeVisible();
      const motion = await css.evaluate((node) => {
        const turn = getComputedStyle(node, "::before");
        return {
          name: turn.animationName,
          state: turn.animationPlayState,
          display: turn.display,
        };
      });
      expect(motion).toEqual({
        name: "spark-orb-turn",
        state: "running",
        display: "block",
      });
    } finally {
      await browser.close();
    }
  });
});

test.describe("The Spark orb under reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("is the still orb, with no animation and no canvas to draw on", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const orb = await openSpark(page);
    await expect(orb).toHaveAttribute("data-engine", "still");
    await expect(orb).toHaveAttribute("data-showing", "css");
    await expect(orb.locator(".spark-orb-still")).toBeVisible();
    await expect(orb.locator("canvas")).toHaveCount(0);
    const light = await orb
      .locator(".spark-orb-still")
      .evaluate((node) => getComputedStyle(node, "::before").display);
    expect(light).toBe("none");
  });
});

test.describe("Spark answers through the API", () => {
  const QUESTION = "How many HP monitors do we have?";

  test("Support asks about stock and sees an answer from the mock with its source, and the conversation reopens after a reload", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await page.getByRole("button", { name: "Spark", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Spark" });
    await dialog.getByRole("textbox", { name: "Ask Spark" }).fill(QUESTION);
    await page.keyboard.press("Enter");

    // What Spark looked at, as a chip that opens the item, and who answered.
    const chip = dialog.getByRole("link", { name: /^Item I-0025/ });
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute("href", "/master-data/items/I-0025");
    await expect(dialog.getByText(/Mock AI/)).toBeVisible();
    // In the thread only: the panel also says the answer aloud in a hidden live region.
    await expect(
      dialog
        .getByRole("list", { name: "Conversation with Spark" })
        .getByText(/on hand/)
        .first(),
    ).toBeVisible();
    // The answer is drawn as formatted text: a bold figure and a list, and no mark left.
    const thread = dialog.getByRole("list", {
      name: "Conversation with Spark",
    });
    await expect(thread.locator("strong").first()).toBeVisible();
    await expect(thread.locator("ul li").first()).toBeVisible();
    await expect(thread).not.toContainText("**");
    // A list answer in the open panel passes axe.
    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(WCAG_TAGS)
      .analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);

    // After a reload the conversation is in the list, and opens with its answer.
    await page.reload();
    await page.getByRole("button", { name: "Spark", exact: true }).click();
    const again = page.getByRole("dialog", { name: "Spark" });
    // The first match is the newest: a retried run leaves older conversations with the same title.
    await again
      .getByRole("button", { name: `Open the conversation: ${QUESTION}` })
      .first()
      .click();
    // In the thread: until it is drawn, the empty panel shows the same words as a suggestion and in the list.
    await expect(
      again
        .getByRole("list", { name: "Conversation with Spark" })
        .getByText(QUESTION),
    ).toBeVisible();
    await expect(
      again.getByRole("link", { name: /^Item I-0025/ }),
    ).toBeVisible();
    await expect(again.getByText(/Mock AI/)).toBeVisible();
  });

  test("a link in an answer moves the page and Spark stays open beside it", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await page.getByRole("button", { name: "Spark", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Spark" });
    await dialog.getByRole("textbox", { name: "Ask Spark" }).fill(QUESTION);
    await page.keyboard.press("Enter");
    const chip = dialog.getByRole("link", { name: /^Item I-0025/ });
    await chip.click();
    await expect(page).toHaveURL(/\/master-data\/items\/I-0025$/);
    // The panel is still there with its conversation, and the focus stayed on the link.
    await expect(dialog).toBeVisible();
    await expect(
      dialog
        .getByRole("list", { name: "Conversation with Spark" })
        .getByText(/on hand/)
        .first(),
    ).toBeVisible();
    await expect(chip).toBeFocused();
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test("a link closes the panel to show the record, and Spark brings the conversation back", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      await page.goto("/");
      await page.getByRole("button", { name: "Spark", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Spark" });
      await dialog.getByRole("textbox", { name: "Ask Spark" }).fill(QUESTION);
      await page.keyboard.press("Enter");
      await expect(
        dialog.getByText(/Spark closes when you open a page or a record/),
      ).toBeVisible();
      await dialog.getByRole("link", { name: /^Item I-0025/ }).click();
      await expect(page).toHaveURL(/\/master-data\/items\/I-0025$/);
      await expect(dialog).toBeHidden();
      await expect(page.locator("#main")).toBeFocused();
      await page.getByRole("button", { name: "Spark", exact: true }).click();
      await expect(
        page
          .getByRole("dialog", { name: "Spark" })
          .getByRole("list", { name: "Conversation with Spark" })
          .getByText(/on hand/)
          .first(),
      ).toBeVisible();
    });
  });

  // #462: under an answer, the toggle that shows the lookups is 44 px tall on a
  // touch screen, the app's rule for touch, and keeps its 32 px for a mouse.
  for (const { device, use, tall } of [
    {
      device: "a touch screen at 390 px",
      use: { hasTouch: true, viewport: { width: 390, height: 844 } },
      tall: true,
    },
    {
      device: "a mouse at 1440 px",
      use: { hasTouch: false, viewport: { width: 1440, height: 900 } },
      tall: false,
    },
  ]) {
    test.describe(`on ${device}`, () => {
      test.use(use);

      test(`the steps toggle under an answer is ${tall ? "44 px tall or more" : "32 px tall"}`, async ({
        page,
      }) => {
        await signInAs(page, "SUPPORT");
        await page.goto("/");
        await page.getByRole("button", { name: "Spark", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "Spark" });
        await dialog.getByRole("textbox", { name: "Ask Spark" }).fill(QUESTION);
        await page.keyboard.press("Enter");
        const toggle = dialog.getByRole("button", { name: /^Made 1 lookup/ });
        await expect(toggle).toBeVisible();
        const box = await toggle.boundingBox();
        if (box === null) throw new Error("The steps toggle has no box.");
        if (tall) expect(box.height).toBeGreaterThanOrEqual(44);
        else expect(Math.round(box.height)).toBe(32);
      });
    });
  }

  // A stand-in for the browser's recogniser: CI has no microphone and no speech
  // service, so this tests Spark's flow and not real recognition, which was only
  // tried by hand. It sends its events in a browser's order and then ends.
  test("Support dictates a question through the speech service, reads it in the field, and nothing is sent until Enter", async ({
    page,
  }) => {
    await page.addInitScript((words) => {
      class StandIn {
        lang = "";
        continuous = false;
        interimResults = false;
        maxAlternatives = 1;
        onstart: (() => void) | null = null;
        onaudiostart: (() => void) | null = null;
        onspeechstart: (() => void) | null = null;
        onresult: ((event: unknown) => void) | null = null;
        onerror: ((event: unknown) => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          setTimeout(() => {
            this.onstart?.();
            this.onaudiostart?.();
            const part = (isFinal: boolean) => ({
              results: [{ isFinal, length: 1, 0: { transcript: words } }],
            });
            this.onresult?.(part(false));
            this.onresult?.(part(true));
            this.onend?.();
          }, 50);
        }
        stop() {
          // Nothing is running that could be stopped: the events are already timed.
        }
        abort() {
          // As stop.
        }
      }
      Reflect.deleteProperty(window, "SpeechRecognition");
      Reflect.set(window, "webkitSpeechRecognition", StandIn);
    }, QUESTION);
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/messages")) {
        asked.push(request.url());
      }
    });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await page.getByRole("button", { name: "Spark", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Spark" });
    await dialog.getByRole("button", { name: "Dictate your question" }).click();
    await expect(dialog.getByText("Before you dictate")).toBeVisible();
    await dialog
      .getByRole("button", { name: "Use the speech service" })
      .click();
    const field = dialog.getByRole("textbox", { name: "Ask Spark" });
    await expect(field).toHaveValue(QUESTION);
    await expect(
      dialog.getByText(/^Check the words, then press Enter to send/),
    ).toBeVisible();
    expect(asked).toEqual([]);

    await field.press("Enter");
    await expect(
      dialog.getByRole("link", { name: /^Item I-0025/ }),
    ).toBeVisible();
    expect(asked).toHaveLength(1);
  });

  test("a role without spark.use has no Spark button, and a direct call is refused", async ({
    page,
  }) => {
    // Shown first for a role that has it, so the button's name cannot be the thing that is wrong.
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Spark", exact: true }),
    ).toBeVisible();

    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/");
    await expectNoButton(page, "Spark");
    await expectRefused("SYSTEM_ADMIN", "GET", "/spark/conversations");
    await expectRefused("SYSTEM_ADMIN", "POST", "/spark/conversations", {});
  });
});

// #688 (ADR 0108): a button under an answer opens a page, and only a press
// does. Each test signs in afresh, so its questions have their own per-minute
// window and not the one the specs above share.
test.describe("Spark offers to open a place", () => {
  async function ask(page: Page, question: string): Promise<Locator> {
    await page.getByRole("button", { name: "Spark", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Spark" });
    await dialog.getByRole("textbox", { name: "Ask Spark" }).fill(question);
    await page.keyboard.press("Enter");
    return dialog;
  }

  async function axeOfPanel(page: Page): Promise<string[]> {
    const { violations } = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(WCAG_TAGS)
      .analyze();
    return violations.map(({ id }) => id);
  }

  test("Support asks for an order's checks, and the page moves only when the button is pressed", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT", { fresh: true });
    await page.goto("/");
    const home = page.url();
    const dialog = await ask(page, "Open SO-0001, the checks");

    const button = dialog.getByRole("link", {
      name: "Open order SO-0001, Checks",
    });
    await expect(button).toBeVisible();
    // Said aloud with the answer, and neither the page nor the focus has moved.
    await expect(
      dialog
        .getByRole("status")
        .getByText(/Button under the answer: Open order SO-0001, Checks\./),
    ).toBeAttached();
    await expect(
      dialog.getByRole("textbox", { name: "Ask Spark" }),
    ).toBeFocused();
    expect(page.url()).toBe(home);
    expect(await axeOfPanel(page)).toEqual([]);

    await button.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/orders\/SO-0001\?tab=checks$/);
    await expect(page.getByRole("tab", { name: /^Checks/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(dialog).toBeVisible();
    await expect(button).toBeFocused();
  });

  test("an answer lists its sources, and Warehouse is refused the roles page in words with no button", async ({
    page,
  }) => {
    await signInAs(page, "WAREHOUSE", { fresh: true });
    await page.goto("/");
    const dialog = await ask(page, "How many HP monitors do we have?");
    await expect(dialog.getByText("Sources Spark looked at")).toBeVisible();
    await expect(
      dialog.getByRole("link", { name: /^Item I-0025/ }),
    ).toBeVisible();

    const field = dialog.getByRole("textbox", { name: "Ask Spark" });
    await field.fill("Open the roles page");
    await field.press("Enter");
    const thread = dialog.getByRole("list", {
      name: "Conversation with Spark",
    });
    await expect(
      thread.getByText("Your role may not open that, so I added no button."),
    ).toBeVisible();
    await expect(
      thread.getByText("Spark looked at no record for this answer."),
    ).toBeVisible();
    await expect(thread.getByRole("link", { name: /^Open / })).toHaveCount(0);
    expect(await axeOfPanel(page)).toEqual([]);
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test("the suggested question gives a button 44 px tall, and a tap closes Spark on the page", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto("/");
      await page.getByRole("button", { name: "Spark", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Spark" });
      await dialog
        .getByRole("button", { name: "Open the orders page" })
        .click();
      const button = dialog.getByRole("link", { name: "Open the Orders page" });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      if (box === null) throw new Error("The button has no box.");
      expect(box.height).toBeGreaterThanOrEqual(44);
      await button.tap();
      await expect(page).toHaveURL(/\/orders$/);
      await expect(dialog).toBeHidden();
      await expect(page.locator("#main")).toBeFocused();
    });
  });
});
