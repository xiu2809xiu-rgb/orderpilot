import {
  itemListSchema,
  itemResponseSchema,
  type ItemDetail,
  type ItemRow,
} from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import {
  callAs,
  checkPage,
  expect,
  signInAs,
  submitOrderFor,
  test,
  untilQuiet,
} from "../src/index.js";

// How long the stock of an item lasts (#156, ADR 0138): the first thing on the
// item's page, and a column of the list. The sample plants one item with none
// left, one that stopped selling and one that has only begun. They are found
// here by what the API says of them, so that no number stands in a test.

const MONTHS = "Months of stock";
const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

/** The items that this question finds, as the product manager gets them. */
async function itemsThat(query: string) {
  const { body } = await callAs(
    "PRODUCT_MANAGER",
    "GET",
    `/master-data/items?pageSize=200&${query}`,
  );
  return itemListSchema.parse(body);
}

async function firstThat(
  query: string,
  is: (item: ItemRow) => boolean = () => true,
): Promise<ItemRow> {
  const found = (await itemsThat(query)).data.find(is);
  if (!found) throw new Error(`no item for ${query}`);
  return found;
}

/** An item as its page gets it. */
async function itemOf(no: string): Promise<ItemDetail> {
  const route = `/master-data/items/${no}`;
  const { body } = await callAs("PRODUCT_MANAGER", "GET", route);
  return itemResponseSchema.parse(body).data;
}

/** An item with stock that no open order asks for. None of the other tests here opens one that lasts this long. */
async function unaskedItem(): Promise<ItemDetail> {
  for (const { no, qtyOnSalesOrder } of (await itemsThat("cover=over-3"))
    .data) {
    if (Number(qtyOnSalesOrder) > 0) continue;
    const item = await itemOf(no);
    if (item.orderLines.length === 0) return item;
  }
  throw new Error("open orders ask for every item");
}

/** What the column says, from the top row down. */
async function monthsShown(page: Page): Promise<string[]> {
  await expect(page.getByRole("columnheader", { name: MONTHS })).toBeVisible();
  const heads = await page.locator("main thead th").allInnerTexts();
  const at = heads.findIndex((head) => head.trim() === MONTHS);
  return page
    .locator(`main tbody tr > :nth-child(${String(at + 1)})`)
    .allInnerTexts();
}

const lead = (page: Page) => page.locator(".rec-lead-big");
const note = (page: Page) => page.locator(".rec-lead-note");
/** What stands beside the item's name. */
const beside = (page: Page) => page.locator(".ph-title");

async function openItem(page: Page, no: string) {
  await page.goto(`/master-data/items/${no}`);
  await expect(lead(page)).toBeVisible();
  await untilQuiet(page);
}

/** How many lines of text something takes. */
const linesOf = (page: Page, of: ".rec-lead-big" | ".rec-lead-note") =>
  page.locator(of).evaluate((el) => {
    const { height } = el.getBoundingClientRect();
    return Math.round(height / parseFloat(getComputedStyle(el).lineHeight));
  });

test("the list says how many months each stock lasts, and sorts what runs out first to the top", async ({
  page,
}) => {
  await signInAs(page, "PRODUCT_MANAGER");
  await page.goto("/master-data/items");
  const head = page.getByRole("columnheader", { name: MONTHS });
  await expect(head).toHaveAttribute("aria-sort", "none");
  await page.getByRole("button", { name: MONTHS, exact: true }).click();
  await expect(head).toHaveAttribute("aria-sort", "ascending");
  // None is left of the first one.
  await expect
    .poll(async () => (await monthsShown(page))[0], {
      message: "what runs out first stands on top",
    })
    .toBe("0.0");
  const rising = (await monthsShown(page)).map(Number);
  expect(rising.filter(Number.isNaN)).toEqual([]);
  expect(rising).toEqual(rising.toSorted((a, b) => a - b));
  // All that is available of it is on its way, so nothing ticks it off.
  await expect(
    page
      .locator("main tbody tr")
      .first()
      .getByText(/^On order$/),
  ).toHaveAttribute("data-family", "neutral");
  await checkPage(page);

  await page.getByRole("button", { name: MONTHS, exact: true }).click();
  await expect(head).toHaveAttribute("aria-sort", "descending");
  await expect
    .poll(async () => Number((await monthsShown(page))[0]), {
      message: "what lasts longest stands on top",
    })
    .toBeGreaterThan(3);
  const falling = (await monthsShown(page)).map(Number);
  expect(falling).toEqual(falling.toSorted((a, b) => b - a));
});

test("the items that nobody can say it of come last either way, and are found behind More filters", async ({
  page,
}) => {
  await signInAs(page, "PRODUCT_MANAGER");
  const { total } = (await itemsThat("")).meta;
  const last = String(Math.ceil(total / 25));
  for (const direction of ["asc", "desc"]) {
    await page.goto(
      `/master-data/items?sort=monthsOfCover&direction=${direction}&pageSize=25&page=${last}`,
    );
    await expect
      .poll(async () => (await monthsShown(page)).slice(-2).toSorted())
      .toEqual(["New", "No sales"]);
  }

  await page.goto("/master-data/items");
  await page.getByRole("button", { name: /^More filters/ }).click();
  await page.getByRole("combobox", { name: MONTHS, exact: true }).click();
  await page.getByRole("option", { name: "Not known", exact: true }).click();
  await expect(page).toHaveURL(
    ({ searchParams }) => searchParams.get("cover") === "unknown",
  );
  await expect(page.locator("main tbody tr")).toHaveCount(2);
  expect((await monthsShown(page)).toSorted()).toEqual(["New", "No sales"]);
});

test("an item's page says first how long its stock lasts and until which day, as the list does", async ({
  page,
}) => {
  // One that open orders leave alone, because the line under it says more when they do not.
  const item = await firstThat(
    "cover=1-to-3",
    ({ qtyOnSalesOrder, qtyOnPurchOrder, availability }) =>
      Number(qtyOnSalesOrder) === 0 &&
      Number(qtyOnPurchOrder) > 0 &&
      availability !== "short",
  );
  const { cover } = await itemOf(item.no);
  expect(cover.monthsOfCover).toBe(item.cover.monthsOfCover);

  // Somebody who sees no prices sees all of it.
  await signInAs(page, "WAREHOUSE");
  await openItem(page, item.no);
  await expect(lead(page)).toHaveText(
    /^Stock lasts \d+\.\d months, until \d{1,2} \w+ \d{4}$/,
  );
  const [figure, day] = (await lead(page).innerText())
    .slice("Stock lasts ".length)
    .split(" months, until ");
  expect(figure).toBe(cover.monthsOfCover);
  expect(new Date(`${String(day)} UTC`).toISOString().slice(0, 10)).toBe(
    cover.runsOutOn,
  );
  await expect(note(page)).toHaveText(
    /^[\d,]+ on hand\. [\d,]+ sold in the last three full months\. [\d,]+ on order, not counted\.$/,
  );
  await checkPage(page);
});

test("an order entered in OrderPilot counts too when open orders need all of an item", async ({
  page,
}) => {
  const item = await unaskedItem();
  const needed = /^[\d,]+ on hand, all needed by open orders\. /;
  await signInAs(page, "PRODUCT_MANAGER");
  await openItem(page, item.no);
  await expect(note(page)).not.toHaveText(needed);

  const orderNo = await submitOrderFor(item.no, String(Number(item.inventory)));
  await openItem(page, item.no);
  await expect(
    page.locator(".rec-list").getByRole("link", { name: orderNo }),
  ).toBeVisible();
  await expect(note(page)).toHaveText(needed);
});

test("an item that is short says so beside its name, that its stock is needed, and its orders by how much", async ({
  page,
}) => {
  const item = await firstThat("availability=short");
  await signInAs(page, "PRODUCT_MANAGER");
  await openItem(page, item.no);
  await expect(
    beside(page).getByText(/^Short: -?[\d,]+ available$/),
  ).toBeVisible();
  await expect(lead(page)).toHaveText(/^Stock lasts /);
  await expect(note(page)).toHaveText(
    /^[\d,]+ on hand, all needed by open orders\. [\d,]+ sold in the last three full months\./,
  );
  await expect(
    page
      .locator(".rec-list")
      .getByText(/^Short by [\d,]+$/)
      .first(),
  ).toBeInViewport({ ratio: 1 });
});

for (const [size, use, lines] of [
  ["a laptop", LAPTOP, { sentence: 1, note: 1 }],
  ["a phone", PHONE, { sentence: 2, note: 3 }],
] as const) {
  test.describe(`An item that its sales say little about, on ${size}`, () => {
    test.use(use);

    test("says so plainly, gives no figure, and its orders still begin on the first screen", async ({
      page,
    }) => {
      const items = [
        await firstThat("sort=monthsOfCover&direction=asc"),
        ...(await itemsThat("cover=unknown")).data,
      ];
      const said: Record<string, readonly [string, RegExp]> = {
        out: [
          "No stock left",
          /^[\d,]+ sold in the last three full months\. [\d,]+ on order\.$/,
        ],
        unsold: [
          "Nothing sold in the last three full months",
          /^[\d,]+ on hand\. [\d,]+ on order\. Without sales, how long it lasts is not known\.$/,
        ],
        new: [
          "Too new to say how long stock lasts",
          /^[\d,]+ on hand\. [\d,]+ sold in the last three full months, the first in \w+ \d{4}\. [\d,]+ on order\.$/,
        ],
      };
      await signInAs(page, "PRODUCT_MANAGER");
      const met: string[] = [];
      for (const item of items) {
        met.push(item.cover.state);
        const [sentence, standsOn] = said[item.cover.state] ?? ["", /^$/];
        await openItem(page, item.no);
        await expect(lead(page)).toHaveText(sentence);
        await expect(note(page)).toHaveText(standsOn);
        expect(
          await linesOf(page, ".rec-lead-big"),
          sentence,
        ).toBeLessThanOrEqual(lines.sentence);
        expect(
          await linesOf(page, ".rec-lead-note"),
          sentence,
        ).toBeLessThanOrEqual(lines.note);
        await expect(page.locator(".rec-list h2")).toBeInViewport({ ratio: 1 });
        // Nothing green beside an empty shelf: what is available is on its way.
        if (item.cover.state === "out") {
          await expect(
            beside(page).getByText(/^[\d,]+ available, all on order$/),
          ).toHaveAttribute("data-family", "neutral");
        }
      }
      expect(met.toSorted()).toEqual(["new", "out", "unsold"]);
      await checkPage(page);
    });
  });
}
