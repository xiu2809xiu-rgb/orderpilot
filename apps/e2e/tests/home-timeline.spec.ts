import type { Page } from "@playwright/test";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// Issue #723: each part of Home shows one main thing, the most important first.
// A unit test cannot say which text of a page is the largest, where a line
// starts or whether nine steps fit side by side, so a browser measures it.

const day = (page: Page) => page.getByRole("region", { name: "My timeline" });
const inHand = (page: Page) => page.locator("main [data-home-lead]");
/** The one button of the task in hand, which is a link when it opens a page. */
const act = (page: Page) => day(page).locator("[data-task-action]");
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

/** Whether the page, or the panel it scrolls in, is wider than it shows. */
const scrollsSideways = (page: Page) =>
  page.evaluate(() =>
    [document.documentElement, document.querySelector("main")].some(
      (el) => el !== null && el.scrollWidth > el.clientWidth,
    ),
  );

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

  test("the tip stands at the end of the button, clear of the lines under it", async ({
    page,
  }) => {
    await openHome(page);
    const button = act(page);
    await button.hover();
    const tip = page.locator('[data-slot="tooltip-content"]');
    await expect(tip).toBeVisible();
    // The tip is drawn first and moved to its button a frame later.
    await expect(async () => {
      const over = await tip.boundingBox();
      const from = await button.boundingBox();
      const first = await day(page).locator(".home-line").first().boundingBox();
      expect(over?.x ?? NaN).toBeGreaterThanOrEqual(
        (from?.x ?? NaN) + (from?.width ?? NaN),
      );
      expect((over?.y ?? NaN) + (over?.height ?? NaN)).toBeLessThanOrEqual(
        first?.y ?? NaN,
      );
    }).toPass({ timeout: 5_000 });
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

// Finance has the longest sentences: "Confirm the payment from" and a name. A
// laptop with the side panel open leaves the page less room than its window has.
test.describe("Home in the widths between", () => {
  for (const width of [768, 1024, 1280]) {
    test(`at ${String(width)} keeps every value whole, apart from the others and inside the page`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await signInAs(page, "FINANCE");
      await page.goto("/");
      await expect(stepsOf(page)).toHaveCount(9);
      await expect(day(page).locator(".home-line")).toHaveCount(4);
      const lines = await day(page)
        .locator(".home-line")
        .evaluateAll((items) =>
          items.map((item) => {
            const parts = [
              ...item.querySelectorAll(
                ".home-line-title, .home-line-when, .home-line-meta",
              ),
            ].map((part) => {
              // The words themselves, not the column they stand in.
              const words = document.createRange();
              words.selectNodeContents(part);
              const { left, right, top, bottom } =
                words.getBoundingClientRect();
              return { left, right, top, bottom };
            });
            return { right: item.getBoundingClientRect().right, parts };
          }),
        );
      for (const { right, parts } of lines) {
        const [title, when, which] = parts;
        if (!title || !when || !which) throw new Error("a value is missing");
        expect(Math.max(title.right, when.right, which.right)).toBeLessThan(
          right + 1,
        );
        // A row is 24 px high.
        expect(when.bottom - when.top).toBeLessThan(30);
        expect(which.bottom - which.top).toBeLessThan(30);
        // On one row they stand side by side, and otherwise under the name.
        expect(when.left >= title.right || when.top >= title.bottom - 1).toBe(
          true,
        );
        expect(which.left).toBeGreaterThanOrEqual(when.right);
      }
      expect(await scrollsSideways(page)).toBe(false);
    });
  }
});

test.describe("Home on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("shows the task and its button first, and does not scroll sideways", async ({
    page,
  }) => {
    await openHome(page);
    await expect(act(page)).toBeInViewport({ ratio: 1 });
    expect(await scrollsSideways(page)).toBe(false);
    await checkPage(page);
  });

  test("never breaks a record's number over two lines", async ({ page }) => {
    await signInAs(page, "APPROVER");
    await page.goto("/");
    await expect(inHand(page)).toContainText(/^Approve SPR-/);
    const lines = await inHand(page).evaluate((lead) => {
      const text = lead.textContent;
      const number = /[A-Z]+(-\d+)+/.exec(text)?.[0] ?? "";
      const from = text.indexOf(number);
      const to = from + number.length;
      // The text may be in one node or in several.
      const nodes = document.createTreeWalker(lead, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let start = 0;
      while (nodes.nextNode()) {
        const node = nodes.currentNode;
        const end = start + (node.textContent?.length ?? 0);
        if (from >= start && from < end) range.setStart(node, from - start);
        if (to > start && to <= end) range.setEnd(node, to - start);
        start = end;
      }
      const tops = [...range.getClientRects()].map((box) =>
        Math.round(box.top),
      );
      return new Set(tops).size;
    });
    expect(lines).toBe(1);
  });
});
