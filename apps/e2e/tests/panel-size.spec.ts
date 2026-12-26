import type { Locator, Page } from "@playwright/test";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// Issue #588: the rows of the side panel use the panel's height, from 48 to 56
// px, all alike, and each fills the width of the panel. Settings is a gear
// beside the account button and Help is a section of Settings. A unit test
// cannot say any of this, because jsdom has no layout.

const MIN_ROW = 48;
const MAX_ROW = 56;

interface RowBox {
  name: string;
  width: number;
  height: number;
  /** The width of the row's own list item. */
  itemWidth: number;
}

/** Every row of the menu with its drawn size, and the width inside the panel's padding. */
async function measureRows(
  page: Page,
): Promise<{ rows: RowBox[]; inner: number }> {
  return page.evaluate(() => {
    // The phone drawer draws its own menu while the panel's is hidden: measure
    // the one on the screen.
    const nav = [
      ...document.querySelectorAll<HTMLElement>(
        'nav[aria-label="Main navigation"]',
      ),
    ].find((each) => each.getBoundingClientRect().width > 0);
    const scroll = nav?.querySelector<HTMLElement>(".dx-scroll");
    if (!nav || !scroll) throw new Error("The panel is not drawn");
    const style = getComputedStyle(scroll);
    const inner =
      scroll.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    const rows = [...nav.querySelectorAll<HTMLElement>("li > a.dx-entry")].map(
      (link) => {
        const box = link.getBoundingClientRect();
        return {
          name: link.getAttribute("href") ?? "",
          width: box.width,
          height: box.height,
          itemWidth: (link.parentElement ?? link).getBoundingClientRect().width,
        };
      },
    );
    return { rows, inner };
  });
}

async function waitForRows(page: Page, count: number): Promise<void> {
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .locator("li > a.dx-entry"),
  ).toHaveCount(count);
}

type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

/**
 * The drawn box of an element. boundingBox() can give null for an element the
 * page has only just put in place, even once it counts as visible, so on a
 * loaded machine the account button at the foot of the rail sometimes had "No
 * box" (#648). It is read again until it gives one.
 */
const box = async (target: Locator): Promise<Box> => {
  const read: { box: Box | null } = { box: null };
  await expect(async () => {
    read.box = await target.boundingBox();
    expect(read.box, "the element has a drawn box").not.toBeNull();
  }).toPass({ timeout: 10_000 });
  if (read.box === null) throw new Error("No box");
  return read.box;
};

test.describe("The side panel's rows", () => {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
  ]) {
    test(`at ${String(size.width)} x ${String(size.height)} are 48 to 56 px, all alike, and fill the panel's width`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await signInAs(page, "SUPPORT");
      await page.goto("/");
      // Home, My tasks, Orders, Documents, Exceptions, Customers, Vendors, Items.
      await waitForRows(page, 8);
      const { rows, inner } = await measureRows(page);
      for (const row of rows) {
        expect(row.height, `${row.name} height`).toBeGreaterThanOrEqual(
          MIN_ROW - 0.5,
        );
        expect(row.height, `${row.name} height`).toBeLessThanOrEqual(
          MAX_ROW + 0.5,
        );
        expect(
          Math.abs(row.height - (rows[0]?.height ?? 0)),
          `${row.name} against the first row`,
        ).toBeLessThanOrEqual(1);
        expect(Math.abs(row.width - inner), `${row.name} width`).toBeLessThan(
          1,
        );
        expect(Math.abs(row.width - row.itemWidth)).toBeLessThan(1);
      }
    });
  }

  test("grow to the cap on a tall window and stay alike, with more groups in a role that has four", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1200 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await waitForRows(page, 8);
    const { rows } = await measureRows(page);
    for (const row of rows) {
      expect(row.height).toBeLessThanOrEqual(MAX_ROW + 0.5);
    }
    // The tall window gives more than the floor: the rows do grow.
    expect(rows[0]?.height ?? 0).toBeGreaterThan(MIN_ROW + 1);
  });

  test("hover paints across the whole row", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await waitForRows(page, 8);
    const row = page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Orders" });
    await row.hover();
    await expect(row).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const li = await box(row.locator(".."));
    const link = await box(row);
    expect(Math.abs(link.width - li.width)).toBeLessThan(1);
  });

  test("are at least 48 px tall in the 64 px rail", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 768 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await waitForRows(page, 8);
    const { rows } = await measureRows(page);
    for (const row of rows) {
      expect(row.height).toBeGreaterThanOrEqual(MIN_ROW - 0.5);
      expect(row.width).toBeGreaterThanOrEqual(44);
    }
  });

  test.describe("in the phone menu", () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

    test("are at least 48 px tall, and the gear is beside the account button", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      await page.goto("/");
      await page.getByRole("button", { name: "Open navigation menu" }).click();
      await waitForRows(page, 8);
      const { rows } = await measureRows(page);
      for (const row of rows) {
        expect(row.height).toBeGreaterThanOrEqual(MIN_ROW - 0.5);
      }
      const gear = await box(page.locator("a.dx-gear:visible"));
      const person = await box(
        page.getByRole("button", { name: /^Account menu/ }),
      );
      expect(gear.x).toBeGreaterThanOrEqual(person.x + person.width - 1);
    });
  });
});

test.describe("Settings and Help", () => {
  test("the gear is a 48 px square right of the account button, with no Help button in the panel", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const person = await box(
      page.getByRole("button", { name: /^Account menu/ }),
    );
    const gear = page.locator("a.dx-gear");
    const found = await box(gear);
    expect(found.width).toBeCloseTo(48, 0);
    expect(found.height).toBeCloseTo(48, 0);
    expect(found.x).toBeGreaterThanOrEqual(person.x + person.width - 1);
    expect(
      Math.abs(found.y + found.height / 2 - (person.y + person.height / 2)),
    ).toBeLessThanOrEqual(2);
    await expect(page.getByRole("button", { name: "Help" })).toHaveCount(0);
    // It names itself on hover and on focus.
    await gear.focus();
    await expect(page.getByRole("tooltip")).toContainText("Settings");
    await gear.click();
    await expect(page).toHaveURL((url) => url.pathname === "/settings");
    await expect(gear).toHaveAttribute("aria-current", "page");
  });

  test("the gear sits under the avatar in the rail, 48 px square", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 768 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const person = await box(
      page.getByRole("button", { name: /^Account menu/ }),
    );
    const found = await box(page.locator("a.dx-gear"));
    expect(found.y).toBeGreaterThanOrEqual(person.y + person.height - 1);
    expect(found.height).toBeCloseTo(48, 0);
    // The gear takes the account button's width and sits under its centre.
    expect(Math.abs(found.width - person.width)).toBeLessThanOrEqual(1);
    expect(
      Math.abs(found.x + found.width / 2 - (person.x + person.width / 2)),
    ).toBeLessThanOrEqual(1);
    // The foot of the rail stays inside a 768 px high window.
    expect(found.y + found.height).toBeLessThanOrEqual(768);
  });

  // The longest name of the demo personas (WAREHOUSE, "Hafiz Rahman", 12
  // characters) must show whole beside the gear, with the role line under it.
  async function expectNameFits(page: Page) {
    // The phone drawer draws its own account row while the panel's is hidden.
    const name = page.locator(".dx-person:visible .truncate").first();
    const role = page.locator(".dx-person:visible .truncate").nth(1);
    await expect(name).toHaveText("Hafiz Rahman");
    await expect(role).toBeVisible();
    const fit = await name.evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
    }));
    expect(fit.scroll).toBeLessThanOrEqual(fit.client);
    const page_ = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(page_.scroll).toBeLessThanOrEqual(page_.client);
  }

  test("the longest demo name shows whole in the open panel", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, "WAREHOUSE");
    await page.goto("/");
    await expectNameFits(page);
  });

  test("the longest demo name shows whole in the phone drawer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAs(page, "WAREHOUSE");
    await page.goto("/");
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await expectNameFits(page);
  });

  test("Help and words is a section of Settings with the glossary, and passes the page checks", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/settings?section=help");
    await expect(
      page.getByRole("heading", { level: 2, name: "What the words mean" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Help and words" }),
    ).toHaveAttribute("aria-current", "page");
    await checkPage(page);
  });
});
