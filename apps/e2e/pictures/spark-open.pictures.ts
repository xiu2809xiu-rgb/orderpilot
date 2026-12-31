import type { Page } from "@playwright/test";
import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// Spark's panel (#688, #728): an answer with its sources, one with a button to
// open a place, one with neither, the empty panel before a first question and
// with the conversations before it, the list of languages, the microphone while
// it listens, and on a laptop the panel beside two open records and maximised.

/** Signs in afresh, so each picture's question has its own per-minute window. */
async function openSpark(page: Page, address = "/") {
  // A stand-in for the browser's speech recognition, which a test browser may not have.
  await page.addInitScript(() => {
    class SpeechRecognition {
      static available = () => Promise.resolve("available");
      processLocally = false;
      onstart: (() => void) | null = null;
      start() {
        setTimeout(() => this.onstart?.(), 20);
      }
      stop() {
        // It listens for as long as the picture takes.
      }
      abort() {
        // As stop.
      }
    }
    Object.assign(window, { SpeechRecognition });
  });
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto(address);
  await page.getByRole("button", { name: "Spark", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spark" });
  await expect(dialog).toBeVisible();
  await untilQuiet(page);
  return dialog;
}

async function ask(page: Page, question: string, address = "/") {
  const dialog = await openSpark(page, address);
  await dialog.getByRole("textbox", { name: "Ask Spark" }).fill(question);
  await page.keyboard.press("Enter");
  return dialog;
}

for (const { size, use } of [
  { size: "1440", use: { viewport: { width: 1440, height: 900 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
]) {
  test.describe(size, () => {
    test.use(use);

    test("the empty panel", async ({ page, picture }) => {
      const dialog = await openSpark(page);
      await expect(
        dialog.getByRole("button", {
          name: "Which of my documents need checking?",
        }),
      ).toBeVisible();
      await page.mouse.move(1, 1);
      await picture(`spark-empty-${size}`);
    });

    test("an answer with sources", async ({ page, picture }) => {
      const dialog = await ask(page, "How many HP monitors do we have?");
      await expect(dialog.getByText("Sources Spark looked at")).toBeVisible();
      await page.mouse.move(1, 1);
      await picture(`spark-sources-${size}`);
    });

    test("an answer with a button", async ({ page, picture }) => {
      const dialog = await ask(page, "Open SO-0001, the checks");
      await expect(
        dialog.getByRole("link", { name: "Open order SO-0001, Checks" }),
      ).toBeVisible();
      await page.mouse.move(1, 1);
      await picture(`spark-button-${size}`);
    });

    test("an answer with neither", async ({ page, picture }) => {
      // The roles are not for this role, and to say so Spark looks nothing up.
      const dialog = await ask(page, "Open the roles page");
      await expect(
        dialog
          .getByRole("list", { name: "Conversation with Spark" })
          .getByText("Spark looked at no record for this answer."),
      ).toBeVisible();
      await page.mouse.move(1, 1);
      await picture(`spark-neither-${size}`);
    });

    test("the conversations before", async ({ page, picture }) => {
      const dialog = await ask(page, "Which orders are waiting for stock?");
      await expect(dialog.getByText(/Mock AI/)).toBeVisible();
      await dialog.getByRole("button", { name: "New conversation" }).click();
      await expect(
        dialog.getByRole("region").getByRole("button").first(),
      ).toBeVisible();
      await untilQuiet(page);
      await page.mouse.move(1, 1);
      await picture(`spark-recent-${size}`);
    });

    test("the languages of dictation", async ({ page, picture }) => {
      await openSpark(page);
      await page.getByRole("combobox", { name: "Dictation language" }).click();
      await expect(page.getByRole("option")).toHaveCount(5);
      await picture(`spark-language-${size}`);
    });

    test("listening", async ({ page, picture }) => {
      const dialog = await openSpark(page);
      await dialog
        .getByRole("button", { name: /^Dictate your question in/ })
        .click();
      await expect(
        dialog.getByText(/^Listening on this computer/),
      ).toBeVisible();
      await page.mouse.move(1, 1);
      await picture(`spark-listening-${size}`);
    });
  });
}

test.describe("on a laptop only", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("beside two open records", async ({ page, picture }) => {
    await signInAs(page, "SUPPORT", { fresh: true });
    await page.goto("/orders/SO-0001");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await openSpark(page, "/orders/SO-0002");
    await page.mouse.move(1, 1);
    await picture("spark-strip-1440");
  });

  test("maximised", async ({ page, picture }) => {
    const dialog = await ask(page, "How many HP monitors do we have?");
    await expect(dialog.getByText("Sources Spark looked at")).toBeVisible();
    await dialog.getByRole("button", { name: "Maximise Spark" }).click();
    await page.mouse.move(1, 1);
    await picture("spark-maximised-1440");
  });
});

test.describe("the orb as it is drawn with motion", () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 3,
    reducedMotion: "no-preference",
  });

  test("by the name", async ({ page, picture }) => {
    const dialog = await openSpark(page);
    await expect(
      dialog.locator('[data-ready="true"], .spark-orb-still').first(),
    ).toBeVisible();
    await page.mouse.move(1, 1);
    await picture("spark-orb", dialog);
  });
});
