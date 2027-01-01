import type { Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import {
  BLOCKS,
  cameAgain,
  cardsMoved,
  expect,
  fillOf,
  forgetFades,
  forgetFill,
  holdAnswers,
  holdFades,
  keptBack,
  runsOutBy,
  sightOf,
  signInAs,
  storeNewDraft,
  storeOrder,
  storeOrderToStart,
  storePackingList,
  tellTheReading,
  test,
  untilQuiet,
  watchFill,
  wordsMoved,
  type HeldAnswers,
} from "../src/index.js";

// Issue #729: a page draws grey blocks while its records are on their way.
// When they come, the blocks melt into the words they stood for, and nothing
// that was there already moves, blinks or goes. The unit tests hold the shape
// of each placeholder; only a browser with the real styles says that it fits.

/** The answers come as they were asked for on one, and the last one first on the other. */
const WINDOWS = [
  {
    size: "laptop",
    lastFirst: false,
    use: { viewport: { width: 1440, height: 900 } },
  },
  {
    size: "phone",
    lastFirst: true,
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
] as const;

/** Files are sent for these, and one sign-in may send ten an hour. */
const SENT: Readonly<Record<string, (page: Page) => Promise<string>>> = {
  "a purchase order that was read": storeOrder,
  "a packing list in a spreadsheet": storePackingList,
  "an order from a purchase order": storeOrderToStart,
};

const A_DRAFT = "a stored draft";

/** What only a running stack can name. */
const FOUND: typeof SENT = {
  ...SENT,
  [A_DRAFT]: async () => `/orders/${(await storeNewDraft()).orderNo}`,
  "an item": async (page) => {
    // Not the first: other tests order more of that one than there is, and its
    // page says so, which takes a line more.
    const answer = await page.request.get(
      "/api/v1/master-data/items?pageSize=1&page=2",
    );
    const { data } = (await answer.json()) as { data: { no: string }[] };
    const [item] = data;
    if (!item) throw new Error("There is no item.");
    return `/master-data/items/${item.no}`;
  },
  "an SPR": async (page) => {
    const answer = await page.request.get("/api/v1/sprs?pageSize=1");
    const { data } = (await answer.json()) as { data: { recordNo: string }[] };
    const [spr] = data;
    if (!spr) throw new Error("There is no SPR.");
    return `/sprs/${spr.recordNo}`;
  },
};

const PAGES: readonly (readonly [Role, string])[] = [
  ["SUPPORT", "/"],
  ["APPROVER", "/"],
  ["MANAGEMENT", "/"],
  ["SYSTEM_ADMIN", "/"],
  ["AUDITOR", "/"],
  ["SUPPORT", "/orders"],
  ["SUPPORT", "/orders/SO-0006"],
  ["SUPPORT", "/orders/SO-0082"],
  ["SUPPORT", "/orders/SO-0082?tab=documents"],
  ["SUPPORT", "/orders/SO-0001?tab=checks"],
  ["SUPPORT", "/orders/new"],
  ["SUPPORT", "/sprs"],
  ["SUPPORT", "an SPR"],
  ["SUPPORT", "an order from a purchase order"],
  ["SUPPORT", A_DRAFT],
  ["SUPPORT", "/documents"],
  ["SUPPORT", "a purchase order that was read"],
  ["SUPPORT", "a packing list in a spreadsheet"],
  ["SUPPORT", "/master-data/customers"],
  ["SUPPORT", "/master-data/customers/C-0004"],
  ["SUPPORT", "/master-data/customers/C-0006"],
  ["SUPPORT", "/master-data/vendors"],
  ["SUPPORT", "/master-data/vendors/V-0001"],
  ["SUPPORT", "/master-data/items"],
  ["SUPPORT", "an item"],
  ["SUPPORT", "/master-data/items/I-0004"],
  ["SUPPORT", "/workflows"],
  ["SUPPORT", "/exceptions"],
  ["PRODUCT_MANAGER", "/insights"],
  ["SYSTEM_ADMIN", "/audit"],
  ["SYSTEM_ADMIN", "/governance"],
  ["SYSTEM_ADMIN", "/governance?tab=users"],
  ["SYSTEM_ADMIN", "/monitoring"],
  ["SYSTEM_ADMIN", "/connectors"],
  ["SUPPORT", "/settings"],
  ["SUPPORT", "/settings?section=ai"],
  ["SYSTEM_ADMIN", "/settings?section=ai"],
  ["SYSTEM_ADMIN", "/settings?section=health"],
];

const AN_ORDER = "an order";

const pressRecord = (which: number) => (page: Page) =>
  page.locator("main tbody a").nth(which).click();

/** Pages that another one leads to: the app draws them where that one stood. */
const LED_TO: readonly (readonly [
  from: string,
  to: string,
  press: (page: Page) => Promise<void>,
])[] = [
  [
    "/orders",
    "a new order",
    (page) =>
      page
        .getByRole("main")
        .getByRole("link", { name: "New order", exact: true })
        .click(),
  ],
  ["/orders", AN_ORDER, pressRecord(0)],
  // Not one of the first: those have a late delivery to tell of.
  ["/master-data/vendors", "a vendor", pressRecord(4)],
];

/**
 * The grey cards of a record are as high as the usual one's. These have more
 * to say, or less, or a longer name, so their cards end up higher or lower,
 * and a draft is a form where every other order is a page. Only what a person
 * reads on them is held to its place.
 */
const UNLIKE_THE_USUAL: ReadonlySet<string> = new Set([
  "/orders/SO-0001?tab=checks",
  "/orders/SO-0082",
  "/orders/SO-0082?tab=documents",
  "/master-data/customers/C-0004",
  "/master-data/items/I-0004",
  A_DRAFT,
  AN_ORDER,
]);

/**
 * How much of the window may be pushed about while a page fills in, by the
 * browser's own measure (Cumulative Layout Shift). 0.1 counts as good.
 */
const PUSHED_AT_MOST = 0.01;

/**
 * Lets the answers come to a page that waits for them, and looks at it after
 * each: what a person saw at one moment is there at the next, in its place.
 */
async function expectACalmFill(
  page: Page,
  name: string,
  answers: HeldAnswers,
): Promise<void> {
  // Otherwise the page has nothing to wait for, and this proves nothing.
  expect(await page.locator(BLOCKS).count()).toBeGreaterThan(0);
  expect
    .soft(await runsOutBy(page), "pixels that its blocks run out of the page")
    .toBe(0);

  const waiting = await sightOf(page);
  const moved: string[] = [];
  let before = waiting;
  const look = async () => {
    const now = await sightOf(page);
    moved.push(...wordsMoved(before.words, now.words));
    if (!UNLIKE_THE_USUAL.has(name))
      moved.push(...cardsMoved(before.cards, now.cards));
    before = now;
  };
  await answers.come(look);
  await look();

  expect.soft(moved, "what moved or went between two answers").toEqual([]);
  const { pushed, away, faded } = await fillOf(page);
  const shift = pushed.reduce((sum, { by }) => sum + by, 0);
  expect
    .soft(shift > PUSHED_AT_MOST ? pushed : [], "what was pushed about")
    .toEqual([]);
  expect.soft(away, "times that the whole page went away").toBe(0);
  expect
    .soft(
      cameAgain(waiting.words, faded),
      "words that were there and came again",
    )
    .toEqual([]);
  // What waited for its place has come, the note under the page too, and
  // nothing of a placeholder is left behind.
  await expect(page.locator(".dx-melting")).toHaveCount(0);
  await expect(page.locator(BLOCKS)).toHaveCount(0);
  await expect.poll(() => keptBack(page)).toEqual([]);
  await expect(page.getByTestId("demo-mark")).toBeVisible();
}

for (const { size, lastFirst, use } of WINDOWS) {
  test.describe(`A page that fills in, on a ${size}`, () => {
    test.use({ ...use, reducedMotion: "no-preference" });

    for (const [role, name] of PAGES) {
      test(`${role} ${name}: what stands there stays where it is`, async ({
        page,
      }) => {
        const isSent = name in SENT;
        if (isSent) test.slow();
        await signInAs(page, role, { fresh: isSent });
        const address = (await FOUND[name]?.(page)) ?? name;
        await watchFill(page);
        const answers = await holdAnswers(page, { lastFirst });
        await page.goto(address);
        await answers.arePending();
        // Its own first words come in slowly too.
        await forgetFades(page);
        await expectACalmFill(page, name, answers);
      });
    }

    for (const [from, to, press] of LED_TO) {
      test(`SUPPORT ${from}, then ${to}: what stands there stays where it is`, async ({
        page,
      }) => {
        await signInAs(page, "SUPPORT");
        await watchFill(page);
        const answers = await holdAnswers(page, {
          lastFirst,
          letThrough: true,
        });
        await page.goto(from);
        await untilQuiet(page);
        await expect(page.locator(BLOCKS)).toHaveCount(0);
        answers.hold();
        await press(page);
        await expect(page.locator(BLOCKS).first()).toBeVisible();
        await answers.arePending();
        await forgetFill(page);
        await expectACalmFill(page, to, answers);
      });
    }
  });

  test.describe(`The grey rows of a list, on a ${size}`, () => {
    test.use(use);

    const heightsOfRows = (page: Page) =>
      page
        .locator("main tbody tr")
        .evaluateAll((rows) =>
          rows.map((row) => row.getBoundingClientRect().height),
        );

    for (const address of [
      "/orders",
      "/sprs",
      "/master-data/customers",
      "/master-data/vendors",
      "/master-data/items",
    ]) {
      test(`${address}: are as high as the usual ones`, async ({ page }) => {
        await signInAs(page, "SUPPORT");
        const answers = await holdAnswers(page);
        await page.goto(address);
        await answers.arePending();
        const [grey = 0] = await heightsOfRows(page);
        expect(grey).toBeGreaterThan(0);
        await answers.come();
        const rows = await heightsOfRows(page);
        // Some rows have a line more or less, so this asks for one in three.
        const usual = rows.filter((height) => Math.abs(height - grey) <= 2);
        expect(
          usual.length * 3,
          `${String(grey)} px, and the rows ${rows.join(", ")}`,
        ).toBeGreaterThanOrEqual(rows.length);
      });
    }
  });
}

test.describe("The fade of a placeholder", () => {
  const CUSTOMERS = "/master-data/customers";
  const blocksOf = (page: Page) =>
    page.locator('main tbody [data-slot="skeleton"]').evaluateAll((blocks) =>
      blocks
        .map((block) => block.getBoundingClientRect())
        .filter(({ width, bottom }) => width > 0 && bottom <= innerHeight)
        .map(({ x, y, width, height }) =>
          [x, y, width, height].map(Math.round),
        ),
    );

  test.describe("with movement", () => {
    test.use({ reducedMotion: "no-preference" });

    test("lays the blocks over the words they stood for, and takes no press", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      await watchFill(page);
      const answers = await holdAnswers(page);
      await page.goto(CUSTOMERS);
      await answers.arePending();
      const blocks = await blocksOf(page);
      expect(blocks.length).toBeGreaterThan(20);
      await holdFades(page, 60);
      await answers.come();

      const layer = page.locator(".dx-melting");
      // One for the rows. The head and the filters may have filled in before.
      const rows = layer.last();
      await expect(rows).toHaveAttribute("aria-hidden", "true");
      const pictures = await page
        .locator(".dx-melting > i")
        .evaluateAll((all) =>
          all
            .map((one) => one.getBoundingClientRect())
            .map(({ x, y, width, height }) =>
              [x, y, width, height].map(Math.round),
            ),
        );
      expect(pictures).toEqual(expect.arrayContaining(blocks));
      const strengthOf = (element: Element) =>
        Number(getComputedStyle(element).opacity);
      expect(await rows.evaluate(strengthOf)).toBeLessThan(1);
      const row = page.locator("main tbody tr").first();
      const coming = await row.evaluate((element) => {
        let strength = 1;
        for (let at: Element | null = element; at; at = at.parentElement)
          strength *= Number(getComputedStyle(at).opacity);
        return strength;
      });
      expect(coming).toBeGreaterThan(0.1);
      expect(coming).toBeLessThan(1);
      // The words can be pressed from the first moment.
      await row.getByRole("link").first().click();
      await expect(page).toHaveURL(/\/master-data\/customers\/C-\d+$/);
    });

    test("leaves nothing of a page that was left while it waited", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      await watchFill(page);
      const answers = await holdAnswers(page);
      const menu = page.getByRole("navigation", { name: "Main navigation" });
      const go = async (name: string) => {
        await menu.getByRole("link", { name }).click();
        await expect(
          page.getByRole("heading", { level: 1, name }),
        ).toBeVisible();
        await answers.arePending();
      };
      // Vendors is opened first, so that its code is there when it is opened
      // again: then nothing stands for the page itself.
      await page.goto("/master-data/vendors");
      await go("Customers");
      expect((await blocksOf(page)).length).toBeGreaterThan(20);
      await holdFades(page, 60);
      await forgetFades(page);
      await go("Vendors");
      expect((await fillOf(page)).faded).toEqual({});
      await expect(page.locator(".dx-melting")).toHaveCount(0);
      await answers.come();
    });
  });

  test("does not take place with less motion: the words are there at once", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await watchFill(page);
    const answers = await holdAnswers(page);
    await page.goto(CUSTOMERS);
    await answers.arePending();
    await holdFades(page, 60);
    await answers.come();
    await expect(page.locator("main tbody a").first()).toBeVisible();
    expect((await fillOf(page)).faded).toEqual({});
    await expect(page.locator(".dx-melting")).toHaveCount(0);
  });
});

test("What lies under blocks that are only shown as blocks waits for nothing", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  await page.goto("/gallery");
  await expect(
    page.locator('main [data-sample] [data-slot="skeleton"]').first(),
  ).toBeAttached();
  await untilQuiet(page);
  await expect.poll(() => keptBack(page)).toEqual([]);
  await expect(page.getByTestId("demo-mark")).toBeVisible();
});

test("What lies under a page that waits is reached by nobody until it has its place", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  const answers = await holdAnswers(page);
  await page.goto("/master-data/customers");
  await answers.arePending();
  const next = page.getByRole("button", { name: "Next page" });
  // Not in the tree that a screen reader reads, and the Tab key passes it by.
  await expect(next).toHaveCount(0);
  await expect(page.locator(".dt-foot")).toBeHidden();
  await expect(page.getByTestId("demo-mark")).toBeHidden();
  await page.getByRole("searchbox").first().focus();
  const reached: string[] = [];
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("Tab");
    reached.push(
      await page.evaluate(
        () => document.activeElement?.closest(".dt-foot")?.className ?? "",
      ),
    );
  }
  expect(reached.filter(Boolean)).toEqual([]);
  await answers.come();
  await untilQuiet(page);
  await expect(next).toBeVisible();
  await expect(page.getByTestId("demo-mark")).toBeVisible();
});

test("A button that somebody's keyboard stands on stays, though its place is not known yet", async ({
  page,
}) => {
  test.slow();
  await signInAs(page, "SUPPORT", { fresh: true });
  const address = await storeOrder(page);
  const tell = await tellTheReading(page);
  const isReading = tell("fields");
  await page.goto(address);
  await isReading;
  const remove = page.getByRole("button", { name: "Delete upload" });
  await remove.focus();

  let letCome: () => void = () => undefined;
  await page.route(/\/api\/v1\/documents\/[^/]+\/fields$/, async (route) => {
    await new Promise<void>((come) => {
      letCome = come;
    });
    await route.fallback();
  });
  // The reading ends, and the fields that will push the button down are on their way.
  await tell(null);
  await expect(page.locator(BLOCKS).first()).toBeVisible();
  await expect(remove).toBeFocused();
  letCome();
  await expect(page.getByRole("group", { name: "Fields found" })).toBeVisible();
  await expect(remove).toBeFocused();
});
