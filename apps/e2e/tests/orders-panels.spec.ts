import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, signInAs, test, untilQuiet, WCAG_TAGS } from "../src/index.js";

// Issue #726: the two side panels of the Orders list, one order's and the
// filters', and the row of controls above the list. What stands where, what
// fits and what moves is measured here, because jsdom has no layout.

const GAP = 8;
/** Sub-pixel layout: half a pixel is the same place. */
const SAME = 0.5;

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

async function openList(page: Page, query = "") {
  await signInAs(page, "SUPPORT");
  await page.goto(`/orders${query}`);
  await expect(page.locator("main tbody tr").first()).toBeVisible();
  await untilQuiet(page);
}

/** Opens the first order of the list from its row's menu, which every width has. */
async function openOrder(page: Page): Promise<Locator> {
  await page
    .getByRole("button", { name: /^Actions for / })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Quick look" }).click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  await untilQuiet(page);
  return panel;
}

async function openFilters(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /^Filters/ }).click();
  const panel = page.getByRole("dialog", { name: "Filters" });
  await expect(panel).toBeVisible();
  return panel;
}

async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Nothing is drawn there.");
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
}

/** A panel stands apart from the window's edge, with round corners, over a dimmed page. */
async function expectFloats(page: Page, panel: Locator) {
  const size = page.viewportSize();
  if (!size) throw new Error("The window has no size.");
  const box = await boxOf(panel);
  expect(box.y).toBeCloseTo(GAP, 0);
  expect(size.width - box.right).toBeCloseTo(GAP, 0);
  expect(size.height - box.bottom).toBeCloseTo(GAP, 0);
  expect(box.x).toBeGreaterThanOrEqual(GAP - SAME);
  await expect(panel).toHaveCSS("border-top-left-radius", "16px");
  await expect(panel).toHaveCSS("border-bottom-right-radius", "16px");
  const dimmed = await page.evaluate(() => {
    const overlay = document.querySelector("[data-slot='sheet-overlay']");
    if (!overlay) return null;
    const { width, height } = overlay.getBoundingClientRect();
    const { backgroundColor } = getComputedStyle(overlay);
    // "rgba(0, 0, 0, 0)" or "oklab(0 0 0 / 0)": a colour with nothing of it left.
    return { width, height, clear: /[,/] 0\)$/.test(backgroundColor) };
  });
  expect(dimmed).toEqual({ ...size, clear: false });
}

async function expectNoAxeFaults(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    .analyze();
  expect(
    violations.map(
      ({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(" ")}`,
    ),
  ).toEqual([]);
}

for (const [name, use] of [
  ["on a laptop", LAPTOP],
  ["on a phone", PHONE],
] as const) {
  test.describe(`An order's side panel ${name}`, () => {
    test.use(use);

    test("floats over the dimmed page and shows all it has to say with nothing to scroll", async ({
      page,
    }) => {
      await openList(page);
      const panel = await openOrder(page);
      await expectFloats(page, panel);
      const region = panel.getByRole("region", { name: "Order summary" });
      const room = await region.evaluate((el) => ({
        down: el.scrollHeight - el.clientHeight,
        across: el.scrollWidth - el.clientWidth,
      }));
      expect(room.down).toBeLessThanOrEqual(1);
      expect(room.across).toBeLessThanOrEqual(1);
      // The sentence is the largest thing in it.
      const sizes = await region.evaluate((el) =>
        [...el.querySelectorAll("*")].map((one) =>
          Number.parseFloat(getComputedStyle(one).fontSize),
        ),
      );
      expect(Math.max(...sizes)).toBe(28);
      await expect(panel.getByText(/days? late, waiting on/)).toHaveCSS(
        "font-size",
        "28px",
      );
    });

    test("puts its nine steps on one line, each large enough to press, and a press moves nothing else", async ({
      page,
    }) => {
      await openList(page);
      const panel = await openOrder(page);
      const steps = panel.getByRole("tab");
      await expect(steps).toHaveCount(9);
      const boxes = await steps.evaluateAll((all) =>
        all.map((one) => {
          const { x, y, width, height } = one.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
      const [first] = boxes;
      if (!first) throw new Error("There is no step.");
      expect(boxes.filter(({ y }) => Math.abs(y - first.y) > SAME)).toEqual([]);
      // Taller than the 44 px of a finger, and wider than the 24 px WCAG asks for.
      expect(Math.min(...boxes.map(({ height }) => height))).toBeGreaterThan(
        43.5,
      );
      expect(Math.min(...boxes.map(({ width }) => width))).toBeGreaterThan(24);

      const facts = panel.getByText("PO number");
      const before = await boxOf(facts);
      const seen = new Set<string>();
      for (let n = 0; n < 9; n += 1) {
        await steps.nth(n).click();
        await expect(steps.nth(n)).toHaveAttribute("aria-selected", "true");
        const details = panel.getByRole("tabpanel");
        await expect(details).toHaveCount(1);
        seen.add(await details.innerText());
        expect((await boxOf(facts)).y).toBeCloseTo(before.y, 0);
      }
      expect(seen.size, "each step says its own").toBe(9);
    });
  });

  test.describe(`The head of the Orders list ${name}`, () => {
    test.use(use);

    test("shows the views, one search and two buttons, and cuts none of them off", async ({
      page,
    }) => {
      await openList(page);
      const tabs = page.getByRole("tablist", { name: "Views" });
      await expect(tabs.getByRole("tab")).toHaveCount(4);
      expect(
        await tabs.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      const search = page.getByRole("searchbox", { name: "Search" });
      const filters = page.getByRole("button", { name: /^Filters/ });
      const more = page.getByRole("button", { name: "More", exact: true });
      const [a, b, c] = [
        await boxOf(search),
        await boxOf(filters),
        await boxOf(more),
      ];
      // One row: the same middle, one after the other, with room between them.
      const middle = ({ y, height }: { y: number; height: number }) =>
        y + height / 2;
      expect(middle(b)).toBeCloseTo(middle(a), 0);
      expect(middle(c)).toBeCloseTo(middle(a), 0);
      expect(b.x).toBeGreaterThan(a.right);
      expect(c.x).toBeGreaterThan(b.right);
      const size = page.viewportSize();
      expect(c.right).toBeLessThanOrEqual((size?.width ?? 0) - GAP);
      // The words of the hint can be read whole.
      const hint = await search.evaluate((el: HTMLInputElement) => {
        const style = getComputedStyle(el);
        const pen = document.createElement("canvas").getContext("2d");
        if (!pen) throw new Error("No canvas.");
        pen.font = style.font;
        return (
          el.clientWidth -
          Number.parseFloat(style.paddingLeft) -
          Number.parseFloat(style.paddingRight) -
          pen.measureText(el.placeholder).width
        );
      });
      expect(hint).toBeGreaterThanOrEqual(0);
    });
  });
}

test.describe("The Filters panel", () => {
  test("floats like the other one, and its button counts what the list then shows", async ({
    page,
  }) => {
    await openList(page);
    const panel = await openFilters(page);
    await expectFloats(page, panel);
    await panel.getByRole("button", { name: "Past due", exact: true }).click();
    const show = panel.getByRole("button", { name: /^Show \d+ orders?$/ });
    await expect(page).toHaveURL(/[?&]overdue=true/);
    const count = /\d+/.exec(await show.innerText())?.[0];
    await show.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByText(new RegExp(`^Showing 1 to \\d+ of ${String(count)}$`)),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Filters 1 filter is on" }),
    ).toBeFocused();
  });

  test("lets a wheel turn the long list of customers, and Escape closes that list only", async ({
    page,
  }) => {
    await openList(page);
    const panel = await openFilters(page);
    await panel.getByRole("combobox", { name: "Customer" }).click();
    const list = page.getByRole("listbox");
    await expect(page.getByRole("option").nth(12)).toBeAttached();
    const { x, y, width, height } = await boxOf(list);
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.wheel(0, 400);
    await expect
      .poll(() => list.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(100);
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  });
});

test.describe("Both side panels", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`pass the accessibility rules in ${scheme}, with everything in them open`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openList(page, "?overdue=true&sort=shipmentDate&dir=asc");
      const order = await openOrder(page);
      await expect(order.getByRole("tab")).toHaveCount(9);
      await expectNoAxeFaults(page);
      await page.keyboard.press("Escape");
      await expect(order).toHaveCount(0);
      const filters = await openFilters(page);
      for (const words of ["More filters", "Columns", "Saved views"]) {
        await filters.getByText(words, { exact: true }).click();
      }
      await expectNoAxeFaults(page);
    });
  }

  /** Slows the way in down, so that its first moment can be measured. */
  const SLOW = ".side-sheet { animation-duration: 60s !important; }";

  test("come in from their own edge, and take their place when the movement ends", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openList(page);
    await page.addStyleTag({ content: SLOW });
    const panel = await openFilters(page);
    const { width } = page.viewportSize() ?? { width: 0 };
    // A moment into a minute, the panel has barely come into the window.
    expect((await boxOf(panel)).x).toBeGreaterThan(width - 40);
    await panel.evaluate((el) => {
      for (const one of el.getAnimations()) one.finish();
    });
    expect(width - (await boxOf(panel)).right).toBeCloseTo(GAP, 0);
  });

  test("are in their place at once for a person who asked for less movement", async ({
    page,
  }) => {
    await openList(page);
    await page.addStyleTag({ content: SLOW });
    const panel = await openFilters(page);
    const { width } = page.viewportSize() ?? { width: 0 };
    expect(width - (await boxOf(panel)).right).toBeCloseTo(GAP, 0);
  });
});
