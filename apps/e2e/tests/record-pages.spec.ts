import type { Role } from "@orderpilot/shared";
import type { Locator, Page } from "@playwright/test";
import {
  expect,
  expectNoAxeFaults,
  signInAs,
  test,
  untilQuiet,
} from "../src/index.js";

// Issue #727: the page of a customer, a vendor and an item in three layers,
// and their lists with the late ones first. What stands where, what fits and
// what a press reaches is measured here, because jsdom has no layout.

interface Records {
  /** The list's own address, under /master-data/. */
  readonly kind: "customers" | "vendors" | "items";
  readonly what: string;
  readonly role: Role;
  /** How much a row of the list needs a look: more of it stands higher. */
  readonly needs: (row: string) => number;
}

const lateIn = (row: string) => Number(/(\d+) late/.exec(row)?.[1] ?? 0);

const CUSTOMERS: Records = {
  kind: "customers",
  what: "A customer's page",
  role: "FINANCE",
  needs: lateIn,
};

const VENDORS: Records = {
  kind: "vendors",
  what: "A vendor's page",
  role: "FINANCE",
  needs: lateIn,
};

const ITEMS: Records = {
  kind: "items",
  what: "An item's page",
  role: "PRODUCT_MANAGER",
  needs: (row) => (row.includes("Short") ? 2 : Number(/\bLow\b/.test(row))),
};

const ALL: readonly Records[] = [CUSTOMERS, VENDORS, ITEMS];

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};
/** The narrowest page that WCAG 2.2 asks for (1.4.10, Reflow). */
const NARROWEST = { width: 320, height: 844 };
/** The smallest target for a finger, by our own rule. */
const TOUCH = 44;
/** The rounding of CI's Chromium. */
const SAME = 1;

async function openList(page: Page, { kind, role }: Records) {
  await signInAs(page, role);
  await page.goto(`/master-data/${kind}`);
  // Only a record's row holds a link: a list that loads draws placeholder rows.
  await expect(page.locator("main tbody a").first()).toBeVisible();
  await untilQuiet(page);
}

/** Opens the first record of its list, which is the one that needs a look most. */
async function openFirst(page: Page, records: Records) {
  await openList(page, records);
  await page.locator("main tbody a").first().click();
  await expect(page).toHaveURL(({ pathname }) =>
    pathname.startsWith(`/master-data/${records.kind}/`),
  );
  await expect(page.locator(".rec-lead-big")).toBeVisible();
  await untilQuiet(page);
  // Words are measured here, so the page's own font has to be the one that draws them.
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function openFolds(page: Page) {
  for (const line of await page.locator("main summary").all()) {
    await line.click();
  }
  await expect(page.locator("main details:not([open])")).toHaveCount(0);
}

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Nothing is drawn there.");
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
}

/** Where the words of something begin, without the box around them. */
const inkOf = (target: Locator) =>
  target.evaluate((el) => {
    const words = document.createRange();
    words.selectNodeContents(el);
    return words.getBoundingClientRect().left;
  });

/** How many pixels of the page itself lie outside it, to the side. */
const outside = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) throw new Error("There is no page.");
    const { scrollWidth } = document.documentElement;
    return Math.max(
      main.scrollWidth - main.clientWidth,
      scrollWidth - window.innerWidth,
    );
  });

/** The tables that are wider than their own box, by name. */
const cutTables = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main [role='region']")]
      .filter((box) => box.scrollWidth > box.clientWidth)
      .map((box) => box.getAttribute("aria-label")),
  );

/**
 * The marks in a table that have no room: less than 4 px to the line of their
 * row, or less than 3 px to the words above or below them in the same cell. The
 * words themselves are measured: a link's box is 44 px high under a finger.
 */
const tightMarks = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main td [data-slot='badge']")]
      .filter((mark) => {
        const cell = mark.closest("td");
        const { top, bottom, height } = mark.getBoundingClientRect();
        if (!cell || height === 0) return false;
        const row = cell.getBoundingClientRect();
        if (top - row.top < 4 || row.bottom - bottom < 4) return true;
        return [...cell.querySelectorAll("*")].some((words) => {
          if (words.childElementCount > 0 || mark.contains(words)) return false;
          if (!words.textContent.trim()) return false;
          const ink = document.createRange();
          ink.selectNodeContents(words);
          const box = ink.getBoundingClientRect();
          const apart = Math.max(top - box.bottom, box.top - bottom);
          return apart > -1 && apart < 3;
        });
      })
      .map((mark) => mark.textContent),
  );

/** What the rows of the page's tables say, cell by cell, and whether their first cell leads anywhere. */
const rowsOf = (page: Page) =>
  page.locator("main tbody tr").evaluateAll((rows) =>
    rows.map((row) => {
      const cells = [...row.querySelectorAll("td")];
      return {
        leads: cells[0]?.querySelector("a") !== null,
        cells: cells.map((cell) =>
          cell.innerText.replace(/\s+/g, " ").trim().toLowerCase(),
        ),
      };
    }),
  );

/** Every piece of text on the page except its title, with the size it is drawn in. */
const textsOf = (page: Page) =>
  page.evaluate(() => {
    const texts: { words: string; size: number }[] = [];
    const walker = document.createTreeWalker(
      document.querySelector("main") ?? document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const words = node.textContent?.trim() ?? "";
      const box = node.parentElement;
      if (!words || !box || box.closest("h1")) continue;
      if (box.getClientRects().length === 0) continue;
      texts.push({ words, size: parseFloat(getComputedStyle(box).fontSize) });
    }
    return texts;
  });

for (const [size, use] of [
  ["on a laptop", LAPTOP],
  ["on a phone", PHONE],
] as const) {
  test.describe(`The record pages ${size}`, () => {
    test.use(use);

    for (const records of ALL) {
      const { what } = records;

      test(`${what}: one sentence is the loudest, and its list begins on the first screen`, async ({
        page,
      }) => {
        await openFirst(page, records);
        const lead = page.locator(".rec-lead-big");
        const texts = await textsOf(page);
        const loudest = Math.max(...texts.map((text) => text.size));
        expect(texts.filter((text) => text.size === loudest)).toEqual([
          { words: await lead.innerText(), size: loudest },
        ]);

        // What matters now, then the list, then what is folded away.
        const first = await boxOf(page.locator(".rec-lead"));
        const list = await boxOf(page.locator(".rec-list"));
        const folds = await boxOf(page.locator(".rec-folds"));
        expect(list.y).toBeGreaterThan(first.bottom);
        expect(folds.y).toBeGreaterThan(list.bottom);
        const heading = page.locator(".rec-list h2");
        await expect(heading).toBeInViewport({ ratio: 1 });
      });

      test(`${what}: everything fits with the folds open, and its words share one edge`, async ({
        page,
      }) => {
        await openFirst(page, records);
        await openFolds(page);
        expect(await outside(page)).toBeLessThanOrEqual(0);
        expect(await cutTables(page)).toEqual([]);
        expect(await tightMarks(page)).toEqual([]);

        const title = await inkOf(page.locator(".rec-list h2"));
        const table = page.locator(".rec-list table");
        for (const part of [
          table.locator("thead th").first(),
          table.locator("tbody td").first(),
        ]) {
          expect(Math.abs((await inkOf(part)) - title)).toBeLessThanOrEqual(
            SAME,
          );
        }

        await page.setViewportSize(NARROWEST);
        await expect.poll(() => outside(page)).toBeLessThanOrEqual(0);
      });

      test(`${what}: a fold opens from anywhere on its line, and by the keyboard`, async ({
        page,
      }) => {
        await openFirst(page, records);
        const folds = await boxOf(page.locator(".rec-folds"));
        for (const fold of await page.locator(".rec-folds > details").all()) {
          const line = fold.locator("summary");
          const { x, width, height } = await boxOf(line);
          expect(Math.abs(x - folds.x)).toBeLessThanOrEqual(SAME);
          expect(Math.abs(width - folds.width)).toBeLessThanOrEqual(SAME);
          expect(height).toBeGreaterThanOrEqual(TOUCH);
          await expect(fold).not.toHaveAttribute("open");
          await line.click({ position: { x: width - 4, y: height / 2 } });
          await expect(fold).toHaveAttribute("open");
          await line.press("Enter");
          await expect(fold).not.toHaveAttribute("open");
        }
      });

      test(`${what}: its list starts with the ones that need a look, and says so in the first screen`, async ({
        page,
      }) => {
        await openList(page, records);
        const rows = page.locator("main tbody tr");
        const needs = (await rows.allInnerTexts()).map(records.needs);
        expect(needs.length).toBeGreaterThan(1);
        expect(needs[0]).toBeGreaterThan(0);
        expect(needs).toEqual([...needs].sort((a, b) => b - a));
        // A phone draws the mark under the number, and its own column is not shown.
        const mark = rows
          .first()
          .locator("[data-slot='badge']")
          .filter({ visible: true });
        await expect(mark).toBeInViewport({ ratio: 1 });
        expect(await tightMarks(page)).toEqual([]);
      });
    }

    test("A list with a link in its head begins where one without does", async ({
      page,
    }) => {
      const heads: { title: number; table: number }[] = [];
      for (const records of [CUSTOMERS, VENDORS]) {
        await openFirst(page, records);
        const card = await boxOf(page.locator(".rec-list"));
        const title = await boxOf(page.locator(".rec-list h2"));
        const table = await boxOf(page.locator(".rec-list table"));
        await expect(page.locator(".rec-list header a")).toHaveCount(
          records === CUSTOMERS ? 1 : 0,
        );
        heads.push({ title: title.y - card.y, table: table.y - card.y });
      }
      const [linked, plain] = heads;
      if (!linked || !plain) throw new Error("Both pages have a list.");
      expect(Math.abs(linked.title - plain.title)).toBeLessThanOrEqual(SAME);
      expect(Math.abs(linked.table - plain.table)).toBeLessThanOrEqual(SAME);
    });
  });
}

test.describe("On a phone nothing gets lost", () => {
  // FINANCE reads every amount and may not open an SPR.
  for (const records of [VENDORS, ITEMS]) {
    test(`${records.what}: a row that leads to no page of its own says what it says on a laptop`, async ({
      page,
    }) => {
      await openFirst(page, { ...records, role: "FINANCE" });
      await openFolds(page);
      const wide = await rowsOf(page);
      expect(wide.filter((row) => !row.leads).length).toBeGreaterThan(0);

      await page.setViewportSize(PHONE.viewport);
      await expect(page.locator("main .rec-under-line").first()).toBeVisible();
      const narrow = (await rowsOf(page)).map((row) => row.cells.join(" "));
      expect(narrow).toHaveLength(wide.length);
      const lost = wide.flatMap((row, at) =>
        row.leads
          ? []
          : row.cells.filter((cell) => !narrow[at]?.includes(cell)),
      );
      expect(lost).toEqual([]);
    });
  }

  test("A vendor's page still says why its totals are hidden", async ({
    page,
  }) => {
    await openFirst(page, { ...VENDORS, role: "SUPPORT" });
    const why = page.getByRole("button", { name: "Why is Total hidden?" });
    await expect(why).toHaveCount(1);
    await page.setViewportSize(PHONE.viewport);
    await expect(page.locator("main .rec-under-line").first()).toBeVisible();
    await expect(why).toHaveCount(1);
    await why.click();
    await expect(page.getByRole("dialog")).toContainText(
      "Prices are hidden unless your role works with pricing.",
    );
  });

  test("A list without filters gives its search the whole row", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE.viewport);
    await openList(page, VENDORS);
    const search = await boxOf(page.getByRole("searchbox", { name: "Search" }));
    const list = await boxOf(page.locator("main [role='region']"));
    expect(Math.abs(search.x - list.x)).toBeLessThanOrEqual(SAME);
    expect(Math.abs(search.right - list.right)).toBeLessThanOrEqual(SAME);
  });
});

test.describe("New order on a customer's page", () => {
  test("starts with that customer, and what is typed there stays that customer's", async ({
    page,
  }) => {
    await openFirst(page, { ...CUSTOMERS, role: "SUPPORT" });
    const no = new URL(page.url()).pathname.split("/").at(-1) ?? "";
    const name = await page.getByRole("heading", { level: 1 }).innerText();
    // The page's one primary action has a key of its own.
    await page.keyboard.press("n");
    await expect(page).toHaveURL(
      ({ pathname, searchParams }) =>
        pathname === "/orders/new" && searchParams.get("customer") === no,
    );
    const customer = page.getByRole("combobox", { name: /^Customer$/ });
    const po = page.getByRole("textbox", { name: /Customer PO number/ });
    await expect(customer).toHaveValue(`${no}  ${name}`);
    await po.fill("E2E-KEPT");

    await test.step("an order for nobody yet is a form of its own", async () => {
      await page.goto("/orders/new");
      await expect(customer).toHaveValue("");
      await expect(po).toHaveValue("");
    });

    await test.step("the customer's form has what was typed", async () => {
      await page.goto(`/orders/new?customer=${no}`);
      await expect(customer).toHaveValue(`${no}  ${name}`);
      await expect(po).toHaveValue("E2E-KEPT");
    });
  });
});

test.describe("A role that may not see amounts", () => {
  // As the page writes an amount: "USD 1,234.00".
  const AMOUNT = /USD\s*-?\d/;

  test("is told why on a customer's page, which has no amount in it", async ({
    page,
  }) => {
    await openFirst(page, CUSTOMERS);
    await openFolds(page);
    await expect(page.locator("main")).toContainText(AMOUNT);

    await signInAs(page, "WAREHOUSE");
    await page.reload();
    const credit = page.locator(".rec-side");
    await expect(credit.getByRole("img", { name: "Hidden" })).toBeVisible();
    await openFolds(page);
    await expect(page.locator("main")).not.toContainText(AMOUNT);
    await credit.getByRole("button").focus();
    await expect(page.getByRole("tooltip")).toContainText(
      "Your role does not include this detail.",
    );
  });
});

test.describe("The accessibility rules", () => {
  /** The first row that holds a link, whose colour has the least to give. */
  const linkedRow = (page: Page) =>
    page
      .locator("main tbody tr")
      .filter({ has: page.getByRole("link") })
      .first();

  for (const scheme of ["light", "dark"] as const) {
    for (const records of ALL) {
      test(`${records.what} and its list pass in ${scheme}, with every fold open and the pointer on a row`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await openList(page, records);
        await expectNoAxeFaults(page, "main", linkedRow(page));
        await openFirst(page, records);
        await openFolds(page);
        await expectNoAxeFaults(page, "main", linkedRow(page));

        // The rest of a wide table goes under the first cell, so its light is
        // solid, and in a plain colour: axe judges no words on a gradient.
        const lit = linkedRow(page);
        await lit.hover();
        const first = lit.locator("td").first();
        await expect(first).toHaveCSS("background-color", /^rgb\(/);
        await expect(first).toHaveCSS("background-image", "none");
      });
    }
  }
});
