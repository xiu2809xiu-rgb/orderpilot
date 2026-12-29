import type { Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import {
  BLOCKS,
  cameAgain,
  expect,
  fillOf,
  forgetFades,
  holdAnswers,
  holdFades,
  keptBack,
  movedBetween,
  signInAs,
  storeNewDraft,
  test,
  untilQuiet,
  watchFill,
  wordsOn,
} from "../src/index.js";

// Issue #729: a page draws grey blocks while its records are on their way.
// When they come, the blocks melt into the words they stood for, and nothing
// that was there already moves, blinks or goes. The unit tests hold the shape
// of each placeholder; only a browser with the real styles says that it fits.

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

/** The addresses that only a running stack can name. */
const A_DRAFT = "a stored draft";
const AN_ITEM = "an item";

const PAGES: readonly (readonly [Role, string])[] = [
  ["SUPPORT", "/"],
  ["APPROVER", "/"],
  ["MANAGEMENT", "/"],
  ["SYSTEM_ADMIN", "/"],
  ["AUDITOR", "/"],
  ["SUPPORT", "/orders"],
  ["SUPPORT", "/orders/SO-0082"],
  ["SUPPORT", "/orders/SO-0082?tab=documents"],
  ["SUPPORT", "/orders/SO-0001?tab=checks"],
  ["SUPPORT", "/orders/new"],
  ["SUPPORT", A_DRAFT],
  ["SUPPORT", "/documents"],
  ["SUPPORT", "/master-data/customers"],
  ["SUPPORT", "/master-data/customers/C-0004"],
  ["SUPPORT", "/master-data/vendors"],
  ["SUPPORT", "/master-data/vendors/V-0002"],
  ["SUPPORT", "/master-data/items"],
  ["SUPPORT", AN_ITEM],
  ["SUPPORT", "/workflows"],
  ["SUPPORT", "/exceptions"],
  ["PRODUCT_MANAGER", "/insights"],
  ["AUDITOR", "/audit"],
  ["SYSTEM_ADMIN", "/governance"],
  ["SYSTEM_ADMIN", "/governance?tab=users"],
  ["SYSTEM_ADMIN", "/monitoring"],
  ["SYSTEM_ADMIN", "/connectors"],
  ["SUPPORT", "/settings"],
  ["SUPPORT", "/settings?section=ai"],
  ["SYSTEM_ADMIN", "/settings?section=ai"],
  ["SYSTEM_ADMIN", "/settings?section=health"],
];

/**
 * How much of the window may be pushed about while a page fills in, by the
 * browser's own measure (Cumulative Layout Shift). 0.1 counts as good.
 */
const PUSHED_AT_MOST = 0.01;

async function addressOf(page: Page, name: string): Promise<string> {
  if (name === A_DRAFT) return `/orders/${(await storeNewDraft()).orderNo}`;
  if (name !== AN_ITEM) return name;
  const answer = await page.request.get("/api/v1/master-data/items?pageSize=1");
  const { data } = (await answer.json()) as { data: { no: string }[] };
  const [item] = data;
  if (!item) throw new Error("There is no item.");
  return `/master-data/items/${item.no}`;
}

for (const [size, use] of [
  ["laptop", LAPTOP],
  ["phone", PHONE],
] as const) {
  test.describe(`A page that fills in, on a ${size}`, () => {
    test.use({ ...use, reducedMotion: "no-preference" });

    for (const [role, name] of PAGES) {
      test(`${role} ${name}: what stands there stays where it is`, async ({
        page,
      }) => {
        await signInAs(page, role);
        const address = await addressOf(page, name);
        await watchFill(page);
        const answers = await holdAnswers(page);
        await page.goto(address);
        await answers.arePending();
        // Otherwise the page has nothing to wait for, and this proves nothing.
        expect(await page.locator(BLOCKS).count()).toBeGreaterThan(0);
        const before = await wordsOn(page);
        await forgetFades(page);
        await answers.come();
        const now = await wordsOn(page);
        const { pushed, away, faded } = await fillOf(page);

        expect
          .soft(movedBetween(before, now), "words that moved or are gone")
          .toEqual([]);
        const shift = pushed.reduce((sum, { by }) => sum + by, 0);
        expect
          .soft(shift > PUSHED_AT_MOST ? pushed : [], "what was pushed about")
          .toEqual([]);
        expect.soft(away, "times that the whole page went away").toBe(0);
        expect
          .soft(
            cameAgain(before, faded),
            "words that were there and came again",
          )
          .toEqual([]);
        // What waited for its place has come, the note under the page too, and
        // nothing of a placeholder is left behind.
        await expect(page.locator(".dx-melting")).toHaveCount(0);
        await expect(page.locator(BLOCKS)).toHaveCount(0);
        await expect.poll(() => keptBack(page)).toEqual([]);
        await expect(page.getByTestId("demo-mark")).toBeVisible();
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
      const { faded: before } = await fillOf(page);
      await go("Vendors");
      expect((await fillOf(page)).faded).toEqual(before);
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
    expect((await fillOf(page)).faded).toEqual([]);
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
