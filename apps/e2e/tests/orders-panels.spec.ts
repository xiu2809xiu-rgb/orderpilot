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
  // Words are measured here, so the page's own font has to be the one that draws them.
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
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

/** Where the words of something begin and end, without the box around them. */
const inkOf = (target: Locator) =>
  target.evaluate((el) => {
    const words = document.createRange();
    words.selectNodeContents(el);
    const { left, right } = words.getBoundingClientRect();
    return { left, right };
  });

/** Whether the keyboard's ring is drawn around it. */
const hasRing = (target: Locator) =>
  target.evaluate((el) => getComputedStyle(el).outlineStyle !== "none");

/** The number in "Show 21 orders", the button at the foot of the Filters panel. */
const counted = async (show: Locator) =>
  Number(/\d+/.exec(await show.innerText())?.[0]);

/** The longest line a step of the sample orders can say: weeks of waiting, and the longer words for what is usual. */
const LONGEST = "Since 11 Nov 2026, 47 days. Usually the same day.";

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

/** The edges of a scrolling region, over all of it, and the ring of a press, over the whole window. */
const OVER_THE_WORDS = ".sr-edges, .click-pulse-layer";

/**
 * The page passes the accessibility rules, the words inside the open panel
 * too. axe judges no contrast of words that something lies over: it calls them
 * "incomplete", which nobody would read. So what lies over a panel's words is
 * taken away first, and a last look makes sure that nothing else does.
 */
async function expectNoAxeFaults(page: Page) {
  await page.addStyleTag({
    content: `${OVER_THE_WORDS} { display: none !important; }`,
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    .analyze();
  expect(
    violations.map(
      ({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(" ")}`,
    ),
  ).toEqual([]);
  const { incomplete } = await new AxeBuilder({ page })
    .include("[role='dialog']")
    .withRules(["color-contrast"])
    .analyze();
  expect(
    incomplete
      .flatMap(({ nodes }) => nodes)
      .filter(({ any }) =>
        any.some(({ message }) => message.includes("overlapped")),
      )
      .map(({ html }) => html),
    "words with something over them, which axe does not judge",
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
        await expect(steps.nth(n)).toBeFocused();
        expect(await hasRing(steps.nth(n)), "a ring is for the keys").toBe(
          false,
        );
        const details = panel.getByRole("tabpanel");
        await expect(details).toHaveCount(1);
        seen.add(await details.innerText());
        expect((await boxOf(facts)).y).toBeCloseTo(before.y, 0);
      }
      expect(seen.size, "each step says its own").toBe(9);
      await page.keyboard.press("ArrowLeft");
      await expect(steps.nth(7)).toBeFocused();
      expect(await hasRing(steps.nth(7)), "the keys show theirs").toBe(true);

      // The step the order is at says the most, and its first words are the
      // longest too. Not every sample order has that much to say, so it is said here.
      await panel.locator("[role='tab'][aria-current='step']").click();
      const now = panel.getByRole("tabpanel");
      await expect(now).toContainText("Now, late");
      await now
        .locator("span")
        .last()
        .evaluate((el, words) => {
          el.textContent = words;
        }, LONGEST);
      await expect(panel.getByText(LONGEST)).toBeVisible();
      expect((await boxOf(facts)).y).toBeCloseTo(before.y, 0);
    });
  });

  test.describe(`The head of the Orders list ${name}`, () => {
    test.use(use);

    // A filter in force adds its count to the button, which takes room from the search.
    for (const [state, query] of [
      ["shows", ""],
      ["with a filter on, still shows", "?overdue=true"],
    ] as const) {
      test(`${state} the views, one search and two buttons, and cuts none of them off`, async ({
        page,
      }) => {
        await openList(page, query);
        const tabs = page.getByRole("tablist", { name: "Views" });
        await expect(tabs.getByRole("tab")).toHaveCount(4);
        expect(
          await tabs.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
        const search = page.getByRole("searchbox", { name: "Search" });
        const filters = page.getByRole("button", { name: /^Filters/ });
        const more = page.getByRole("button", { name: "More", exact: true });
        // On a phone the number of filters takes the room of the button's picture, and only then.
        await expect(filters.locator("svg")).toBeVisible({
          visible: query === "" || use === LAPTOP,
        });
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
        // The strip of views ends where the page's column does, or before.
        expect((await boxOf(tabs)).right).toBeLessThanOrEqual(c.right + SAME);
        // The words of the hint can be read whole. The field itself says how
        // much room it gives them: its cross for clearing takes some.
        const hint = await search.evaluate((el: HTMLInputElement) => {
          const { fontFamily, fontSize, fontWeight, letterSpacing } =
            getComputedStyle(el);
          const words = document.createElement("span");
          words.textContent = el.placeholder;
          Object.assign(words.style, {
            position: "absolute",
            whiteSpace: "pre",
            fontFamily,
            fontSize,
            fontWeight,
            letterSpacing,
          });
          document.body.append(words);
          const needs = words.getBoundingClientRect().width;
          words.remove();
          const has = Number.parseFloat(
            getComputedStyle(el, "::placeholder").width,
          );
          return { needs, has, font: `${fontSize} ${fontFamily}` };
        });
        expect(hint.needs, JSON.stringify(hint)).toBeLessThanOrEqual(
          hint.has + SAME,
        );
      });
    }
  });
}

test.describe("The head of the Orders list on the narrowest phone", () => {
  test.use({ ...PHONE, viewport: { width: 320, height: 700 } });

  test("keeps the strip of views inside the page, where it scrolls to the last of them", async ({
    page,
  }) => {
    await openList(page);
    const tabs = page.getByRole("tablist", { name: "Views" });
    expect(
      await tabs.evaluate((el) => el.scrollWidth - el.clientWidth),
      "it is longer than the page is wide",
    ).toBeGreaterThan(1);
    const edge = (
      await boxOf(page.getByRole("button", { name: "More", exact: true }))
    ).right;
    expect((await boxOf(tabs)).right).toBeLessThanOrEqual(edge + SAME);
    const last = tabs.getByRole("tab").last();
    await last.click();
    await expect(last).toHaveAttribute("aria-selected", "true");
    expect((await boxOf(last)).right).toBeLessThanOrEqual(edge + SAME);
  });
});

test.describe("The views above the list", () => {
  test("show the keyboard's ring to the keys, and not to a press", async ({
    page,
  }) => {
    await openList(page);
    const views = page.getByRole("tablist", { name: "Views" }).getByRole("tab");
    await views.nth(2).click();
    await expect(views.nth(2)).toBeFocused();
    expect(await hasRing(views.nth(2))).toBe(false);
    await page.keyboard.press("ArrowLeft");
    await expect(views.nth(1)).toBeFocused();
    expect(await hasRing(views.nth(1))).toBe(true);
  });
});

test.describe("The Filters panel", () => {
  test("floats like the other one, and its button counts what the list then shows", async ({
    page,
  }) => {
    await openList(page);
    const told = page.getByText(/^Showing 1 to \d+ of \d+$/);
    const panel = await openFilters(page);
    await expectFloats(page, panel);
    const show = panel.getByRole("button", { name: /^Show \d+ orders?$/ });
    // All of the list, and not only the page of it that is on screen.
    await expect
      .poll(async () => {
        const listed = Number(/\d+$/.exec(await told.innerText())?.[0]);
        return listed - (await counted(show));
      })
      .toBe(0);
    const all = await counted(show);
    const pastDue = panel.getByRole("button", {
      name: "Past due",
      exact: true,
    });
    await pastDue.click();
    // The address changes a moment before the page does.
    await expect(pastDue).toHaveAttribute("aria-pressed", "true");
    const count = await counted(show);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(all);
    await show.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByText(new RegExp(`^Showing 1 to \\d+ of ${String(count)}$`)),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Filters 1 filter is on" }),
    ).toBeFocused();
  });

  test("draws its lists as one kind of control, and keeps its words on the two edges they share", async ({
    page,
  }) => {
    await openList(page, "?overdue=true");
    const panel = await openFilters(page);
    const list = (name: string) => panel.getByRole("combobox", { name });
    const look = (name: string) =>
      list(name).evaluate((el) => {
        const { border, borderRadius, backgroundColor, color, font } =
          getComputedStyle(el);
        const { width, height } = el.getBoundingClientRect();
        return {
          border,
          borderRadius,
          backgroundColor,
          color,
          font,
          width,
          height,
        };
      });
    const usual = await look("Stage and status");
    expect(await look("Customer")).toEqual(usual);
    expect(await look("Sort by")).toEqual(usual);

    const edges = await boxOf(list("Stage and status"));
    const clear = await inkOf(
      panel.getByRole("button", { name: "Clear filters" }),
    );
    expect(clear.right).toBeCloseTo(edges.right, 0);
    await panel.getByText("Columns", { exact: true }).click();
    const reset = await inkOf(
      panel.getByRole("button", { name: "Reset columns" }),
    );
    expect(reset.left).toBeCloseTo(edges.x, 0);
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
    // Measured in the moment the panel is put on the page: a panel that comes in
    // is still outside the window then, however short its way in is.
    await page.evaluate(() => {
      const seen = window as unknown as { firstGap?: number };
      const watch = new MutationObserver(() => {
        const panel = document.querySelector('[role="dialog"]');
        if (!panel) return;
        watch.disconnect();
        seen.firstGap = window.innerWidth - panel.getBoundingClientRect().right;
      });
      watch.observe(document.body, { childList: true, subtree: true });
    });
    await openFilters(page);
    const firstGap = await page.evaluate(
      () => (window as unknown as { firstGap?: number }).firstGap,
    );
    expect(firstGap).toBeCloseTo(GAP, 0);
  });
});
