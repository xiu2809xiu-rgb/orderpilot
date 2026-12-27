import type { Page } from "@playwright/test";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// Issue #723: each part of Home shows one main thing, the most important first.
// A unit test cannot say which text of a page is the largest, where a line
// starts or whether nine steps fit side by side, so a browser measures it.

const day = (page: Page) => page.getByRole("region", { name: "My timeline" });
const inHand = (page: Page) => page.locator("main [data-home-lead]");
const stepsOf = (page: Page) =>
  page
    .getByRole("region", { name: "Orders in each step" })
    .getByRole("listitem");

/** Home with everything it asks for on the page. */
async function openHome(page: Page): Promise<void> {
  await signInAs(page, "SUPPORT");
  await page.goto("/");
  await expect(inHand(page)).toBeVisible();
  await expect(stepsOf(page)).toHaveCount(9);
}

test.describe("Home on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the task in hand is the largest text of the page", async ({ page }) => {
    await openHome(page);
    const sizes = await page.evaluate(() => {
      const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
      const lead = document.querySelector("main [data-home-lead]");
      const others = [...document.querySelectorAll("main *")].filter(
        (el) =>
          el !== lead &&
          [...el.childNodes].some(
            (node) =>
              node.nodeType === Node.TEXT_NODE &&
              (node.textContent ?? "").trim() !== "",
          ),
      );
      return lead
        ? { lead: size(lead), next: Math.max(...others.map(size)) }
        : null;
    });
    expect(sizes).not.toBeNull();
    expect(sizes?.lead ?? 0).toBeGreaterThan(sizes?.next ?? Infinity);
  });

  test("the greeting, the names of the parts and the main button start at one edge", async ({
    page,
  }) => {
    await openHome(page);
    const upload = page
      .locator("main")
      .getByRole("link", { name: "Upload a PO" });
    await expect(upload).toBeVisible();
    const { title, names } = await page.evaluate(() => {
      const h1 = document.querySelector("main h1");
      return {
        // The space its first letter has on its own left is pulled out of the
        // heading (optical.css), so that pull is taken off again here.
        title: h1
          ? h1.getBoundingClientRect().left -
            parseFloat(getComputedStyle(h1).marginLeft)
          : NaN,
        names: [...document.querySelectorAll("main .home-label")].map(
          (el) => el.getBoundingClientRect().left,
        ),
      };
    });
    // Now, Next, Done today and Orders in each step.
    expect(names).toHaveLength(4);
    const button = await upload.boundingBox();
    for (const left of [...names, button?.x ?? NaN]) {
      expect(Math.abs(left - title)).toBeLessThanOrEqual(1);
    }
  });

  test("the lines of a list share their columns, and each value stands near its words", async ({
    page,
  }) => {
    await openHome(page);
    const lines = await day(page)
      .locator(".home-line")
      .evaluateAll((items) =>
        items.map((item) => {
          const box = (selector: string) =>
            item.querySelector(selector)?.getBoundingClientRect();
          // The words themselves, not the column they stand in.
          const words = document.createRange();
          words.selectNodeContents(item.querySelector("a") ?? item);
          return {
            title: box(".home-line-title")?.left ?? NaN,
            words: words.getBoundingClientRect().right,
            when: box(".home-line-when")?.left ?? NaN,
            which: box(".home-line-meta")?.left ?? NaN,
          };
        }),
      );
    expect(lines).toHaveLength(4);
    for (const column of ["title", "when", "which"] as const) {
      const lefts = lines.map((line) => line[column]);
      expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(1);
    }
    // The longest title decides where the next column starts: a gap away.
    const longest = Math.max(...lines.map((line) => line.words));
    const gap = (lines[0]?.when ?? NaN) - longest;
    expect(gap).toBeGreaterThan(8);
    expect(gap).toBeLessThan(48);
  });

  test("the words of every part start at one edge", async ({ page }) => {
    await signInAs(page, "APPROVER");
    await page.goto("/");
    const overdue = page
      .getByRole("region", { name: "Overdue orders" })
      .locator(".home-line-title");
    await expect(overdue.first()).toBeVisible();
    await expect(inHand(page)).toBeVisible();
    const lefts = await page
      .locator("main .home-line-title, main .home-facts")
      .evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect().left),
      );
    expect(lefts.length).toBeGreaterThan(5);
    expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(1);
  });

  test("only the dot of the task in hand is filled with the accent", async ({
    page,
  }) => {
    await openHome(page);
    const fills = await day(page).evaluate((section) => {
      const dot = (selector: string) => {
        const entry = section.querySelector(selector);
        return entry ? getComputedStyle(entry, "::after").backgroundColor : "";
      };
      return { now: dot(".home-now"), next: dot(".home-line") };
    });
    const accent = await page
      .locator("main")
      .getByRole("link", { name: "Upload a PO" })
      .evaluate((link) => getComputedStyle(link).backgroundColor);
    expect(fills.now).toBe(accent);
    expect(fills.next).not.toBe(accent);
  });

  test("the tip of the button covers none of the lines under it", async ({
    page,
  }) => {
    await openHome(page);
    await day(page).locator("button[data-task-action]").hover();
    const tip = page.locator('[data-slot="tooltip-content"]');
    await expect(tip).toBeVisible();
    const over = await tip.boundingBox();
    const first = await day(page).locator(".home-line").first().boundingBox();
    expect((over?.y ?? NaN) + (over?.height ?? NaN)).toBeLessThanOrEqual(
      first?.y ?? NaN,
    );
  });

  test("the nine steps stand side by side, and no name is cut off", async ({
    page,
  }) => {
    await openHome(page);
    const steps = await stepsOf(page).evaluateAll((items) =>
      items.map((item) => ({
        top: Math.round(item.getBoundingClientRect().top),
        cut: [...item.querySelectorAll(".home-step-name")].some(
          (name) => name.scrollWidth > name.clientWidth + 1,
        ),
      })),
    );
    expect(new Set(steps.map((step) => step.top)).size).toBe(1);
    expect(steps.filter((step) => step.cut)).toEqual([]);
  });

  test("a finished task gives its place to the next one, and Undo brings it back", async ({
    page,
  }) => {
    await signInAs(page, "WAREHOUSE");
    await page.goto("/");
    const next = day(page).locator(".home-line-title").first();
    await expect(next).toBeVisible();
    const first = await inHand(page).innerText();
    const second = await next.innerText();
    await expect(day(page).getByText("Nothing yet.")).toBeVisible();

    await day(page).locator("button[data-task-action]").click();
    await expect(inHand(page)).toHaveText(second);
    await expect(day(page).locator(".home-done a")).toHaveCount(1);

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(inHand(page)).toHaveText(first);
    await expect(day(page).getByText("Nothing yet.")).toBeVisible();
  });

  for (const role of ["APPROVER", "SYSTEM_ADMIN", "WAREHOUSE"] as const) {
    test(`${role}: Home passes the page checks`, async ({ page }) => {
      await signInAs(page, role);
      await page.goto("/");
      await expect(inHand(page)).toBeVisible();
      await checkPage(page);
    });
  }
});

test.describe("Home on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("shows the task and its button first, and does not scroll sideways", async ({
    page,
  }) => {
    await openHome(page);
    await expect(day(page).locator("button[data-task-action]")).toBeInViewport({
      ratio: 1,
    });
    const wide = await page.evaluate(() =>
      [document.documentElement, document.querySelector("main")].some(
        (el) => el !== null && el.scrollWidth > el.clientWidth,
      ),
    );
    expect(wide).toBe(false);
    await checkPage(page);
  });
});
