import type { Locator, Page } from "@playwright/test";
import {
  expect,
  expectNoAxeFaults,
  signInAs,
  test,
  untilQuiet,
} from "../src/index.js";

// Issue #728: every dropdown is one of ours. Where a list opens, what fits in
// it and what the keyboard and a finger find is measured here, because jsdom
// has no layout. The items are the widest use: four fields, one of them behind
// More filters, and the rows of a page at its foot.

/** Sub-pixel layout: half a pixel is the same place. */
const SAME = 0.5;

const LAPTOP = { viewport: { width: 1366, height: 768 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

async function openItems(page: Page) {
  await signInAs(page, "PRODUCT_MANAGER");
  await page.goto("/master-data/items");
  await expect(page.locator("main tbody tr").first()).toBeVisible();
  await untilQuiet(page);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/**
 * A field by the words of its label. While a list is open the rest of the page
 * is hidden from a screen reader, and from a query by role with it.
 */
const field = (page: Page, label: string) =>
  page.getByRole("combobox", {
    name: label,
    exact: true,
    includeHidden: true,
  });

const listOf = (page: Page) => page.getByRole("listbox");
const rowsOf = (page: Page) => listOf(page).getByRole("option");

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Nothing is drawn there.");
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
}

/** Opens a list, and waits until it has come in: it grows for 150 ms. */
async function open(page: Page, name: string, how: "click" | "tap" = "click") {
  await field(page, name)[how]();
  await expect(listOf(page)).toBeVisible();
  await expect
    .poll(async () => {
      const first = await boxOf(listOf(page));
      const second = await boxOf(listOf(page));
      return Math.abs(first.height - second.height);
    })
    .toBeLessThan(SAME);
}

const styleOf = (target: Locator, name: string) =>
  target.evaluate(
    (el, key) => getComputedStyle(el).getPropertyValue(key),
    name,
  );

/** How much of the row at the end of a scrolling list is in sight: 0 is none of it, 1 all. */
const lastRowInSight = (list: Locator, rows: string) =>
  list.evaluate((el, each) => {
    const end = el.getBoundingClientRect().bottom;
    for (const row of el.querySelectorAll(each)) {
      const { top, bottom, height } = row.getBoundingClientRect();
      if (top <= end && bottom > end) return (end - top) / height;
    }
    return 1;
  }, rows);

/** A list that goes on says so by ending in the middle of a row, where the words are. */
async function expectToGoOn(list: Locator, rows = "[role=option]") {
  await expect.poll(() => lastRowInSight(list, rows)).toBeGreaterThan(0.35);
  expect(await lastRowInSight(list, rows)).toBeLessThan(0.65);
}

/** The list behind Columns, once it has come in. */
async function openColumns(page: Page, how: "click" | "tap") {
  await page.getByRole("button", { name: /^Columns/ })[how]();
  const list = page.getByRole("list", { name: "Show and order columns" });
  await expect(list.getByRole("listitem")).toHaveCount(11);
  await untilQuiet(page);
  return list;
}

/** Whether the line that shows where the keyboard is stands round a row. */
const hasLine = async (row: Locator) =>
  (await styleOf(row, "box-shadow")).includes("inset");

/** Whether a closed field has the ring that says so of it. */
const hasRing = async (closed: Locator) =>
  (await styleOf(closed, "box-shadow")).includes(" 3px");

test.describe("a dropdown on a laptop", () => {
  test.use(LAPTOP);

  test("opens under its field, inside the window, and moves nothing", async ({
    page,
  }) => {
    await openItems(page);
    const brand = field(page, "Brand");
    const before = await boxOf(brand);
    await open(page, "Brand");
    const list = await boxOf(page.locator("[data-slot=select-content]"));
    expect(Math.abs(list.x - before.x)).toBeLessThanOrEqual(SAME);
    expect(list.y).toBeGreaterThan(before.bottom);
    expect(list.y - before.bottom).toBeLessThanOrEqual(12);
    expect(list.width).toBeGreaterThanOrEqual(before.width - SAME);
    expect(list.bottom).toBeLessThanOrEqual(LAPTOP.viewport.height);
    expect(
      await styleOf(
        page.locator("[data-slot=select-content]"),
        "border-radius",
      ),
    ).toBe("16px");
    const row = await boxOf(rowsOf(page).nth(1));
    expect(row.height).toBeGreaterThanOrEqual(36 - SAME);
    expect(row.height).toBeLessThan(40);
    // What the browser's own list never did: the page keeps still behind it.
    const after = await boxOf(brand);
    expect(after).toEqual(before);
  });

  test("keeps the width of its field, whichever language is chosen", async ({
    page,
  }) => {
    // A stand-in for the browser's speech recognition, which a test browser may not have.
    await page.addInitScript(() => {
      function SpeechRecognition() {
        return undefined;
      }
      SpeechRecognition.available = () => Promise.resolve("available");
      Object.assign(window, { SpeechRecognition });
    });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await page.getByRole("button", { name: "Spark", exact: true }).click();
    const language = field(page, "Dictation language");
    await expect(language).toBeVisible();
    await untilQuiet(page);
    const short = await boxOf(language);
    await open(page, "Dictation language");
    await rowsOf(page).filter({ hasText: "Bahasa Melayu" }).click();
    await expect(language).toHaveText("Bahasa Melayu");
    const long = await boxOf(language);
    expect(Math.abs(long.width - short.width)).toBeLessThanOrEqual(SAME);
    // And the longest name is not cut.
    expect(
      await language
        .getByText("Bahasa Melayu")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  });

  test("is used by the keyboard alone, which sees where it is", async ({
    page,
  }) => {
    await openItems(page);
    const brand = field(page, "Brand");
    await page.getByRole("searchbox").focus();
    await page.keyboard.press("Tab");
    await expect(brand).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(rowsOf(page).first()).toBeFocused();
    expect(await hasLine(rowsOf(page).first())).toBe(true);
    await page.keyboard.press("End");
    const last = rowsOf(page).last();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 1 });
    const wanted = await last.innerText();
    await page.keyboard.press("Enter");
    await expect(listOf(page)).toHaveCount(0);
    await expect(brand).toBeFocused();
    expect(await hasRing(brand)).toBe(true);
    await expect(brand).toHaveText(wanted);
    await expect(page).toHaveURL(
      (url) => url.searchParams.get("brand") === wanted,
    );
  });

  test("lights a row for the mouse without the keyboard's line, from its opening to the choice", async ({
    page,
  }) => {
    await openItems(page);
    await open(page, "Brand");
    const rows = rowsOf(page);
    await expect(rows.first()).toBeFocused();
    expect(await hasLine(rows.first())).toBe(false);
    const still = await styleOf(rows.nth(2), "background-color");
    await rows.nth(2).hover();
    await expect
      .poll(() => styleOf(rows.nth(2), "background-color"))
      .not.toBe(still);
    expect(await hasLine(rows.nth(2))).toBe(false);

    // A key brings the line, and the mouse takes it away again.
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => hasLine(rows.nth(3))).toBe(true);
    await rows.nth(5).hover();
    await expect(rows.nth(5)).toBeFocused();
    expect(await hasLine(rows.nth(5))).toBe(false);
    await rows.nth(5).click();
    const brand = field(page, "Brand");
    await expect(brand).toBeFocused();
    expect(await hasRing(brand)).toBe(false);

    // And so for a menu of actions.
    await page.getByRole("button", { name: "More", exact: true }).click();
    const print = page.getByRole("menuitem", { name: "Print" });
    await print.hover();
    await expect(print).toBeFocused();
    expect(await hasLine(print)).toBe(false);
  });

  test("opens upwards at the foot of a page", async ({ page }) => {
    await openItems(page);
    const rows = field(page, "Rows per page");
    await rows.scrollIntoViewIfNeeded();
    await open(page, "Rows per page");
    const list = await boxOf(page.locator("[data-slot=select-content]"));
    const under = await boxOf(rows);
    expect(list.bottom).toBeLessThan(under.y);
    expect(list.y).toBeGreaterThanOrEqual(0);
    // Three short numbers: no wider than they need, beside so narrow a field.
    expect(list.width).toBeGreaterThanOrEqual(under.width - SAME);
    expect(list.width).toBeLessThan(under.width * 1.5);
    await rowsOf(page).filter({ hasText: "10" }).click();
    await expect(page).toHaveURL(
      (url) => url.searchParams.get("pageSize") === "10",
    );
  });

  test("takes no room of its own in a form: the button beside it stands level", async ({
    page,
  }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/governance?tab=ai");
    const last = field(page, "Classification");
    await expect(last).toBeVisible();
    await untilQuiet(page);
    const one = await boxOf(last);
    const other = await boxOf(
      page.getByRole("button", { name: "Check", exact: true }),
    );
    expect(Math.abs(one.y - other.y)).toBeLessThanOrEqual(SAME);
    expect(Math.abs(one.bottom - other.bottom)).toBeLessThanOrEqual(SAME);
  });

  test("shows the nine roles and their any at once", async ({ page }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/audit");
    await page.getByRole("button", { name: /^More filters/ }).click();
    await untilQuiet(page);
    await open(page, "Role");
    await expect(rowsOf(page)).toHaveCount(10);
    await expect(rowsOf(page).first()).toBeInViewport({ ratio: 1 });
    await expect(rowsOf(page).last()).toBeInViewport({ ratio: 1 });
    await expect(
      page.locator("[data-slot=select-scroll-down-button]"),
    ).toHaveCount(0);
  });

  test("a list to search that goes on ends in the middle of a row", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/orders");
    await expect(page.locator("main tbody tr").first()).toBeVisible();
    await page
      .getByRole("button", { name: /^Filters/ })
      .first()
      .click();
    await untilQuiet(page);
    await field(page, "Customer").click();
    await expect(listOf(page)).toBeVisible();
    await expectToGoOn(listOf(page));

    await page.goto("/orders/new");
    await page.getByRole("combobox", { name: /^Customer/ }).click();
    await expect(rowsOf(page).nth(6)).toBeAttached();
    await expectToGoOn(listOf(page));
  });

  test("a list to search starts level with its field, with its tick at the row's end", async ({
    page,
  }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/audit");
    await page.getByRole("button", { name: /^More filters/ }).click();
    await untilQuiet(page);
    const action = await boxOf(field(page, "Action"));
    await open(page, "Action");
    const card = await boxOf(page.locator("[data-slot=popover-content]"));
    expect(Math.abs(card.x - action.x)).toBeLessThanOrEqual(SAME);
    // Nothing is chosen yet, so the tick is at the first row, "Any action".
    const row = rowsOf(page).first();
    const tick = await boxOf(row.locator("svg"));
    expect((await boxOf(row)).right - tick.right).toBeLessThanOrEqual(16);

    // A customer's number stands right before the tick, at the end too.
    await signInAs(page, "SUPPORT");
    await page.goto("/orders");
    await expect(page.locator("main tbody tr").first()).toBeVisible();
    await page
      .getByRole("button", { name: /^Filters/ })
      .first()
      .click();
    await untilQuiet(page);
    await open(page, "Customer");
    const second = rowsOf(page).nth(1);
    const number = await boxOf(second.getByText(/^C-\d{4}$/));
    const place = await boxOf(second.locator("svg"));
    expect(place.x - number.right).toBeLessThanOrEqual(12);
    expect((await boxOf(second)).right - place.right).toBeLessThanOrEqual(16);
  });

  test("shows the eleven columns of the items at once", async ({ page }) => {
    await openItems(page);
    const list = await openColumns(page, "click");
    expect(
      await list.evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBeLessThanOrEqual(0);
  });

  test("closes alone: the other filters or the question it stands in stay open", async ({
    page,
  }) => {
    await openItems(page);
    await page.getByRole("button", { name: /^More filters/ }).click();
    await open(page, "Vendor");
    await page.keyboard.press("Escape");
    await expect(listOf(page)).toHaveCount(0);
    await expect(field(page, "Vendor")).toBeVisible();
    await open(page, "Vendor");
    await rowsOf(page).nth(1).click();
    await expect(page).toHaveURL((url) => url.searchParams.has("vendor"));
    await expect(field(page, "Vendor")).toBeVisible();

    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/governance");
    await page.getByRole("button", { name: "Copy a role" }).click();
    await open(page, "Copy from");
    await page.keyboard.press("Escape");
    await expect(listOf(page)).toHaveCount(0);
    await expect(
      page.getByRole("dialog", { name: "Copy a role" }),
    ).toBeVisible();
    await expect(field(page, "Copy from")).toBeFocused();
  });

  test("a list to search ends inside a low window", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 420 });
    await signInAs(page, "SUPPORT");
    await page.goto("/orders");
    await expect(page.locator("main tbody tr").first()).toBeVisible();
    await page
      .getByRole("button", { name: /^Filters/ })
      .first()
      .click();
    const customer = field(page, "Customer");
    await customer.scrollIntoViewIfNeeded();
    await untilQuiet(page);
    await customer.click();
    const card = page.locator("[data-slot=popover-content]").last();
    await expect(card.getByRole("option").first()).toBeVisible();
    await expect
      .poll(async () => (await boxOf(card)).bottom)
      .toBeLessThanOrEqual(420);
    expect((await boxOf(card)).y).toBeGreaterThanOrEqual(0);
    // The rows scroll inside the card, so the last one can be reached.
    await page.keyboard.press("End");
    await expect(card.getByRole("option").last()).toBeInViewport();
  });

  test("the nine demo roles fit a low laptop without scrolling", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Demo role" }).click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveCount(9);
    await untilQuiet(page);
    const { hidden, bottom } = await menu.evaluate((el) => ({
      hidden: el.scrollHeight - el.clientHeight,
      bottom: el.getBoundingClientRect().bottom,
    }));
    expect(hidden).toBeLessThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(LAPTOP.viewport.height);
  });
});

test.describe("on a phone", () => {
  test.use(PHONE);

  test("a dropdown has rows for a finger, and its list stays inside the window", async ({
    page,
  }) => {
    await openItems(page);
    await page
      .getByRole("button", { name: /^Filters/ })
      .first()
      .tap();
    for (const name of ["Brand", "Availability"]) {
      expect((await boxOf(field(page, name))).height).toBeGreaterThanOrEqual(
        44 - SAME,
      );
      await open(page, name, "tap");
      const list = await boxOf(page.locator("[data-slot=select-content]"));
      expect(list.x).toBeGreaterThanOrEqual(0);
      expect(list.right).toBeLessThanOrEqual(PHONE.viewport.width);
      expect(list.bottom).toBeLessThanOrEqual(PHONE.viewport.height);
      const row = rowsOf(page).nth(1);
      expect((await boxOf(row)).height).toBeGreaterThanOrEqual(44 - SAME);
      await row.tap();
      await expect(listOf(page)).toHaveCount(0);
    }
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.has("brand") && url.searchParams.has("availability"),
    );
  });

  test("a form's list to search ends where its field does, and shows that it goes on", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/orders/new");
    const customer = page.getByRole("combobox", { name: /^Customer/ });
    await customer.tap();
    await expect(rowsOf(page).nth(5)).toBeAttached();
    await expectToGoOn(listOf(page));
    const card = await boxOf(page.locator("[data-lookup-list]"));
    const over = await boxOf(customer);
    expect(Math.abs(card.x - over.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(card.right - over.right)).toBeLessThanOrEqual(1);
  });

  test("a menu of the top bar keeps the bar's own gap to the window's edges", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Demo role" }).tap();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveCount(9);
    await untilQuiet(page);
    const box = await boxOf(menu);
    expect(box.x).toBeGreaterThanOrEqual(12 - SAME);
    expect(box.right).toBeLessThanOrEqual(PHONE.viewport.width - 12 + SAME);
    expect(box.bottom).toBeLessThanOrEqual(PHONE.viewport.height);
  });

  test("the tools of a list share one row, and More keeps its name", async ({
    page,
  }) => {
    await openItems(page);
    const more = page.getByRole("button", { name: "More", exact: true });
    const columns = page.getByRole("button", { name: /^Columns/ });
    const [dots, beside] = [await boxOf(more), await boxOf(columns)];
    expect(Math.abs(dots.y - beside.y)).toBeLessThanOrEqual(SAME);
    expect(dots.width).toBeGreaterThanOrEqual(44 - SAME);
    expect(dots.height).toBeGreaterThanOrEqual(44 - SAME);
    expect(dots.right).toBeLessThanOrEqual(PHONE.viewport.width);

    // Its columns are more than a phone shows, and the list says so.
    await expectToGoOn(await openColumns(page, "tap"), "li");
  });
});

test.describe("the accessibility rules", () => {
  // As tall as the page: a list closes when its window changes size.
  test.use({ viewport: { width: 1366, height: 2400 } });

  for (const scheme of ["light", "dark"] as const) {
    test(`hold for an open list with the pointer on a row, in ${scheme}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      // Two lists that fit: axe judges no words that a list has out of sight.
      await openItems(page);
      await open(page, "Availability");
      await expectNoAxeFaults(page, "[role=listbox]", rowsOf(page).nth(2), {
        menuOpen: true,
      });
      for (const key of ["Tab", "Shift+Tab"]) {
        await page.keyboard.press(key);
        await expect(listOf(page).locator(":focus")).toHaveCount(1);
      }
      await page.keyboard.press("Escape");

      await signInAs(page, "SUPPORT");
      await page.goto("/orders");
      await expect(page.locator("main tbody tr").first()).toBeVisible();
      await page
        .getByRole("button", { name: /^Filters/ })
        .first()
        .click();
      await untilQuiet(page);
      await open(page, "Customer");
      // A word that few customers have in their names.
      await page.keyboard.type("Security");
      await expect.poll(() => rowsOf(page).count()).toBeLessThan(6);
      expect(await rowsOf(page).count()).toBeGreaterThan(1);
      await expectNoAxeFaults(page, "[role=listbox]", rowsOf(page).nth(1));
    });
  }
});
