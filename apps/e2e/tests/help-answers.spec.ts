import { helpTopic, type HelpTopicId } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import {
  expect,
  expectNoAxeFaults,
  signInAs,
  test,
  untilQuiet,
} from "../src/index.js";

// The help guide in the app (#732, ADR 0127): Spark answers "How do I ...?" from
// it and shows the page the answer came from, and Settings has the same pages
// for a person who does not ask Spark. Whether what they say is true is held by
// help-guide.spec.ts.

const SIZES = [
  { where: "a laptop", use: { viewport: { width: 1440, height: 900 } } },
  {
    where: "a phone",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
] as const;

const titleOf = (id: HelpTopicId): string => {
  const topic = helpTopic(id);
  if (!topic) throw new Error(`The guide has no page ${id}.`);
  return topic.title;
};

/** The guide in the section Help and words of Settings. */
const guide = (page: Page) =>
  page.getByRole("region", { name: "What do you want to do?" });

/** The heading of the page of the guide that is open. */
const heading = (page: Page, id: HelpTopicId) =>
  page.locator("#main").getByRole("heading", { level: 2, name: titleOf(id) });

for (const { where, use } of SIZES) {
  test.describe(`On ${where}`, () => {
    test.use(use);

    test("Spark says how something is done, and the page of the guide that it read opens", async ({
      page,
    }) => {
      // Its own sign-in, so the question counts against no other test's minute.
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto("/");
      await page.getByRole("button", { name: "Spark", exact: true }).click();
      const spark = page.getByRole("dialog", { name: "Spark" });
      const field = spark.getByRole("textbox", { name: "Ask Spark" });
      await field.fill("How do I upload a customer's PO?");
      await field.press("Enter");
      await expect(spark.getByText("From the help guide")).toBeVisible();
      const source = spark.getByRole("link", {
        name: titleOf("upload-document"),
      });
      await untilQuiet(page);
      await expectNoAxeFaults(page, "[data-spark-panel]", source);

      await source.click();
      await expect(heading(page, "upload-document")).toBeVisible();
      await untilQuiet(page);
      await expectNoAxeFaults(page, "#main");
      await page
        .locator("#main")
        .getByRole("link", { name: "Open the Upload page" })
        .click();
      await expect(page).toHaveURL(/\/upload$/);
    });

    test("Settings finds a page while a person types, and leads back to where they were", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      await page.goto("/settings?section=help");
      await expect(guide(page)).toBeVisible();
      await untilQuiet(page);
      await expectNoAxeFaults(page, "#main");

      await guide(page).getByText("Orders", { exact: true }).click();
      const own = guide(page).getByRole("link", {
        name: titleOf("cancel-order"),
      });
      await expect(own).toBeVisible();
      // What other roles do stands under it, quieter. The closed subjects have such a line too.
      await expect(
        guide(page)
          .getByText("For other roles")
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
      await expectNoAxeFaults(page, "#main", own);

      const search = guide(page).getByRole("searchbox", {
        name: "Search the help guide",
      });
      await search.fill("approve an spr");
      const found = guide(page).getByRole("link", {
        name: titleOf("decide-spr"),
      });
      await expect(found).toBeVisible();
      await untilQuiet(page);
      await expectNoAxeFaults(page, "#main", found);
      // Enter goes on to what was found, and Enter again opens it.
      await search.press("Enter");
      await expect(found).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(heading(page, "decide-spr")).toBeFocused();
      await expect(
        page.getByText("Who does this: Management approver."),
      ).toBeVisible();
      await expectNoAxeFaults(page, "#main");

      await page.getByRole("link", { name: "All pages" }).click();
      await expect(search).toHaveValue("approve an spr");
      await expect(found).toBeFocused();
      await search.fill("bake a cake");
      await expect(
        guide(page).getByText("The guide has no page on that."),
      ).toBeVisible();
    });
  });
}
