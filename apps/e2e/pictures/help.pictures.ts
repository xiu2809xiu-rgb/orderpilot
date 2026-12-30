import type { Page } from "@playwright/test";
import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// The help guide (#732): how it stands in Settings, what a search finds, a page
// of it for the person whose job it is and for somebody else, and what Spark
// answers from it: how something is done, what a word means, a question that no
// page answers, and the question it offers in its empty panel.

/** A phone: its scroll bar lies over the page, where a narrow window's takes room. */
const PHONE = { hasTouch: true, isMobile: true } as const;

const guide = (page: Page) =>
  page.getByRole("region", { name: "What do you want to do?" });

async function openGuide(page: Page, topic?: string) {
  await signInAs(page, "SUPPORT");
  const more = topic === undefined ? "" : `&topic=${topic}`;
  await page.goto(`/settings?section=help${more}`);
  await expect(
    page.locator("#main").getByRole("heading", { level: 2 }).first(),
  ).toBeVisible();
  await untilQuiet(page);
}

/** Signs in afresh, so each picture's question has its own per-minute window. */
async function openSpark(page: Page) {
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Spark", exact: true }).click();
  const spark = page.getByRole("dialog", { name: "Spark" });
  await expect(spark).toBeVisible();
  await untilQuiet(page);
  return spark;
}

for (const { size, use } of [
  { size: "1440", use: { viewport: { width: 1440, height: 900 } } },
  { size: "390", use: { viewport: { width: 390, height: 844 }, ...PHONE } },
]) {
  test.describe(size, () => {
    test.use(use);

    test("the guide as it opens", async ({ page, picture }) => {
      await openGuide(page);
      await picture(`help-guide-${size}`);
    });

    test("a subject opened", async ({ page, picture }) => {
      await openGuide(page);
      await guide(page).getByText("Tasks", { exact: true }).click();
      await expect(
        guide(page).getByText("For other roles").filter({ visible: true }),
      ).toBeVisible();
      await page.mouse.move(1, 1);
      await picture(`help-subject-${size}`);
    });

    test("a search", async ({ page, picture }) => {
      await openGuide(page);
      await guide(page).getByRole("searchbox").fill("send a pi");
      await expect(guide(page).getByRole("link").first()).toBeVisible();
      await untilQuiet(page);
      await picture(`help-search-${size}`);
    });

    test("a page of a person's own work", async ({ page, picture }) => {
      await openGuide(page, "upload-document");
      await picture(`help-page-${size}`);
    });

    test("a page about another role's work", async ({ page, picture }) => {
      await openGuide(page, "decide-spr");
      await picture(`help-other-role-${size}`);
    });

    for (const { what, question } of [
      { what: "how", question: "How do I upload a customer's PO?" },
      { what: "meaning", question: "What is a PI?" },
      { what: "close", question: "How do I reserve stock for a customer?" },
      { what: "told", question: "Cancel SO-0006" },
    ]) {
      test(`Spark is asked: ${question}`, async ({ page, picture }) => {
        const spark = await openSpark(page);
        const field = spark.getByRole("textbox", { name: "Ask Spark" });
        await field.fill(question);
        await field.press("Enter");
        await expect(spark.getByText(/Mock AI/)).toBeVisible();
        await untilQuiet(page);
        await page.mouse.move(1, 1);
        await picture(`help-spark-${what}-${size}`);
      });
    }

    test("Spark's empty panel", async ({ page, picture }) => {
      await openSpark(page);
      await page.mouse.move(1, 1);
      await picture(`help-spark-empty-${size}`);
    });
  });
}

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a search that finds nothing", async ({ page, picture }) => {
    await openGuide(page);
    await guide(page).getByRole("searchbox").fill("bake a cake");
    await expect(
      guide(page).getByText("The guide has no page on that."),
    ).toBeVisible();
    await picture("help-nothing-1440");
  });
});
