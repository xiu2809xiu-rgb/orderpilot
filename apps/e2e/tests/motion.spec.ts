import type { Locator, Page } from "@playwright/test";
import {
  expect,
  glideAt,
  holdGlides,
  letGlide,
  seenOf,
  signInAs,
  test,
  untilQuiet,
  type Place,
} from "../src/index.js";

// Issue #729: movement that tells a person something. The other browser tests
// run with less motion, so the ones that look at a movement turn it on.

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

/** A strip of tabs or links whose highlight glides, and two of its entries. */
interface Strip {
  name: string;
  size: typeof LAPTOP | typeof PHONE;
  open: (page: Page) => Promise<void>;
  strip: (page: Page) => Locator;
  /** The entry that has the highlight. */
  entry: (strip: Locator, name: RegExp) => Locator;
  /** What a person presses in it, when that is not the entry itself. */
  press?: (entry: Locator) => Locator;
  from: RegExp;
  to: RegExp;
}

const link = (strip: Locator, name: RegExp) =>
  strip.getByRole("link", { name });
const tab = (strip: Locator, name: RegExp) => strip.getByRole("tab", { name });

const settings = {
  open: async (page: Page) => {
    await page.goto("/settings");
  },
  strip: (page: Page) =>
    page.getByRole("navigation", { name: "Settings sections" }),
  entry: link,
  from: /^Account/,
};
const orders = {
  open: async (page: Page) => {
    await page.goto("/orders");
    await expect(page.locator("main tbody tr").first()).toBeVisible();
  },
  strip: (page: Page) => page.getByRole("tablist", { name: "Views" }),
  entry: tab,
  from: /^All/,
};

const STRIPS: Strip[] = [
  {
    name: "the side menu",
    size: LAPTOP,
    open: async (page) => {
      await page.goto("/");
    },
    strip: (page) => page.locator(".dx-groups"),
    entry: link,
    from: /^Home/,
    to: /^Orders/,
  },
  {
    ...settings,
    name: "the menu of Settings",
    size: LAPTOP,
    to: /^Appearance/,
  },
  {
    ...settings,
    name: "the menu of Settings on a phone",
    size: PHONE,
    to: /^Privacy/,
  },
  { ...orders, name: "the tabs of Orders", size: LAPTOP, to: /^Held up/ },
  {
    ...orders,
    name: "the tabs of Orders on a phone",
    size: PHONE,
    to: /^Needs me/,
  },
  {
    name: "the open records",
    size: LAPTOP,
    open: async (page) => {
      await page.goto("/master-data/customers/C-0001");
      await untilQuiet(page);
      await page.goto("/master-data/customers/C-0002");
    },
    strip: (page) =>
      page.getByRole("navigation", { name: "Open records" }).getByRole("list"),
    entry: (strip, name) => strip.locator(".dx-tab").filter({ hasText: name }),
    press: (entry) => entry.getByRole("link"),
    from: /C-0002/,
    to: /C-0001/,
  },
];

/** Whether two boxes are the same one, to half a pixel or to what is asked. */
function expectSamePlace(one: Place, other: Place, within = 0.5) {
  for (const edge of ["left", "top", "right", "bottom"] as const) {
    expect(
      Math.abs(one[edge] - other[edge]),
      `${edge}: ${String(one[edge])} and ${String(other[edge])}`,
    ).toBeLessThanOrEqual(within);
  }
}

const placeOf = (target: Locator): Promise<Place> =>
  target.evaluate((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return { left, top, right, bottom };
  });

/** The colour of an entry's own ground, and its thin edge. */
const groundOf = (target: Locator) =>
  target.evaluate((element) => {
    const { backgroundColor, boxShadow } = getComputedStyle(element);
    return `${backgroundColor} ${boxShadow}`;
  });

const NO_GROUND = "rgba(0, 0, 0, 0) none";

test.describe("The highlight glides", () => {
  test.use({ reducedMotion: "no-preference" });

  for (const each of STRIPS) {
    test.describe(each.name, () => {
      test.use(each.size);

      test("sets off from the entry a person leaves and ends at the one they pick", async ({
        page,
      }) => {
        await signInAs(page, "SUPPORT");
        await each.open(page);
        await untilQuiet(page);
        const strip = each.strip(page);
        const from = each.entry(strip, each.from);
        const to = each.entry(strip, each.to);
        const ground = await groundOf(from);
        expect(ground).not.toBe(NO_GROUND);
        // There is one highlight at a time: neither entry has a ground of its own.
        const expectNoOther = async () => {
          expect(await groundOf(from)).toBe(NO_GROUND);
          expect(await groundOf(to)).toBe(NO_GROUND);
        };
        await holdGlides(strip);

        // By keyboard, so that no pointer rests on the entry and tints it.
        await (each.press?.(to) ?? to).press("Enter");
        const start = await glideAt(strip, 0);
        expectSamePlace(start.now, await placeOf(from));
        // It looks like the one at rest.
        expect(start.ground).toBe(ground);
        await expectNoOther();

        // On the way it is between the two, and nothing cuts it off or covers it.
        await untilQuiet(page);
        const { now, end } = await glideAt(strip, 0.2);
        const way = (at: Place) => at.left + at.top;
        const [least = 0, most = 0] = [way(start.now), way(end)].sort(
          (a, b) => a - b,
        );
        expect(way(now)).toBeGreaterThan(least + 1);
        expect(way(now)).toBeLessThan(most - 1);
        expectSamePlace(await seenOf(page, strip), now, 2);
        // Asked again, because at the first moment a ground that fades in is not there yet.
        await expectNoOther();

        const last = await glideAt(strip, 1);
        expectSamePlace(last.now, last.end);
        await letGlide(strip);
        expect(await groundOf(to)).toBe(ground);
        expect(await groundOf(from)).toBe(NO_GROUND);
      });
    });
  }

  test("a second pick sets off from where the highlight is by then", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await settings.open(page);
    await untilQuiet(page);
    const strip = settings.strip(page);
    const ground = await groundOf(link(strip, settings.from));
    await holdGlides(strip);
    await link(strip, /^AI assistant/).click();
    const { now } = await glideAt(strip, 0.2);
    const picked = link(strip, /^Privacy/);
    await picked.click();
    await expect(picked).toHaveAttribute("data-glide", "on");
    const again = await glideAt(strip, 0);
    expectSamePlace(again.now, now);
    await expect(strip.locator("[data-glide]")).toHaveCount(1);
    await letGlide(strip);
    // The pointer still rests on it, and its tint gives way to the highlight.
    expect(await groundOf(picked)).toBe(ground);
  });
});

test("With less motion the highlight changes its place at once", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT");
  await settings.open(page);
  await untilQuiet(page);
  const strip = settings.strip(page);
  await expect(strip).toHaveAttribute("data-glides", "");
  const ground = await groundOf(link(strip, settings.from));
  await strip.evaluate((element) => {
    new MutationObserver(() => {
      document.body.dataset.glided = "yes";
    }).observe(element, { subtree: true, attributeFilter: ["data-glide"] });
  });
  const picked = link(strip, /^Appearance/);
  await picked.click();
  await expect(picked).toHaveAttribute("aria-current", "page");
  await expect.poll(() => groundOf(picked)).toBe(ground);
  await expect(page.locator("body")).not.toHaveAttribute("data-glided");
});
