import type { Locator, Page } from "@playwright/test";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// Issue #588: the rows of the side panel use the panel's height, all alike, and
// each fills the width of the panel. Settings is a gear beside the account
// button and Help is a section of Settings. Issue #701 made the text 20 px, the
// icons 28 px and the rows up to 72 px. A unit test cannot say any of this,
// because jsdom has no layout.

const MIN_ROW = 48;
const MAX_ROW = 72;
/** Richie's laptop: 1920 by 1080 at 125 percent, less the browser and the taskbar. */
const LAPTOP = { width: 1536, height: 730 };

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
    test(`at ${String(size.width)} x ${String(size.height)} are 48 to 72 px, all alike, and fill the panel's width`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await signInAs(page, "SUPPORT");
      await page.goto("/");
      // Home, My tasks, Orders, SPRs, Documents, Exceptions, Customers, Vendors, Items.
      await waitForRows(page, 9);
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
    await waitForRows(page, 9);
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
    await waitForRows(page, 9);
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
    await waitForRows(page, 9);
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
      await waitForRows(page, 9);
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

/** Words are measured in Geist, never in the font that stands in while it loads. */
async function fontArrived(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.load('12px "Geist Variable"');
  });
}

/**
 * The width left beside the words, below zero when an ellipsis cuts them. It
 * waits until the words are drawn: an element can have its text before it has a
 * place on the page, and then its words and its box are both 0 px wide, which
 * reads as "nothing is cut". That let a cut role pass now and then (#701).
 */
async function roomBeside(words: Locator): Promise<number> {
  await fontArrived(words.page());
  const read = { room: 0 };
  await expect(async () => {
    const { box, drawn } = await words.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return {
        box: el.getBoundingClientRect().width,
        drawn: range.getBoundingClientRect().width,
      };
    });
    expect(drawn, "the words are drawn").toBeGreaterThan(0);
    read.room = box - drawn;
  }).toPass({ timeout: 10_000 });
  return read.room;
}

/** The words and icons of the menu that is on the screen, as they are drawn. */
async function measureWords(page: Page) {
  await fontArrived(page);
  return page.evaluate(() => {
    const nav = [
      ...document.querySelectorAll<HTMLElement>(
        'nav[aria-label="Main navigation"]',
      ),
    ].find((each) => each.getBoundingClientRect().width > 0);
    const scroll = nav?.querySelector<HTMLElement>(".dx-scroll");
    if (!nav || !scroll) throw new Error("The panel is not drawn");
    const rows = [...nav.querySelectorAll<HTMLElement>("li > a.dx-entry")].map(
      (link) => {
        const label = link.querySelector<HTMLElement>(".truncate");
        const icon = link.querySelector("svg");
        const badge = link.querySelector('[data-slot="count-badge"]');
        if (!label || !icon) throw new Error("A row has no name or no icon");
        const box = label.getBoundingClientRect();
        const drawn = document.createRange();
        drawn.selectNodeContents(label);
        return {
          name: label.textContent,
          size: getComputedStyle(label).fontSize,
          icon: icon.getBoundingClientRect().width,
          left: box.left,
          cut: drawn.getBoundingClientRect().width > box.width,
          clear:
            badge === null || box.right <= badge.getBoundingClientRect().left,
        };
      },
    );
    return { rows, overflow: scroll.scrollHeight - scroll.clientHeight };
  });
}

test.describe("The side panel's words and icons (#701)", () => {
  for (const role of [
    "SUPPORT",
    "APPROVER",
    "AUDITOR",
    "SYSTEM_ADMIN",
  ] as const) {
    test(`are 20 px and 28 px on a laptop, whole, and the panel does not scroll: ${role}`, async ({
      page,
    }) => {
      await page.setViewportSize(LAPTOP);
      await signInAs(page, role);
      await page.goto("/");
      await expect(page.locator("li > a.dx-entry").first()).toBeVisible();
      const { rows, overflow } = await measureWords(page);
      expect(rows.length).toBeGreaterThan(4);
      for (const row of rows) {
        expect(row.size, row.name).toBe("20px");
        expect(row.icon, row.name).toBeCloseTo(28, 0);
        expect(row.cut, `${row.name} is cut off`).toBe(false);
        expect(row.clear, `${row.name} runs under its count`).toBe(true);
      }
      // The Auditor has eleven rows in four groups, the most of any role.
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }

  test("start on one line, from Spectra's mark to the signed-in person", async ({
    page,
  }) => {
    await page.setViewportSize(LAPTOP);
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    await waitForRows(page, 9);
    const mark = page.locator("aside img.brand-tile");
    await expect(mark).toBeVisible();
    // The drawing itself arrived: a broken address still gives a box.
    await expect
      .poll(() =>
        mark.evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
    const product = await box(
      page.locator("aside").getByText("OrderPilot", { exact: true }),
    );
    const person = await box(page.locator(".dx-person .truncate").first());
    const { rows } = await measureWords(page);
    for (const row of rows) {
      expect(Math.abs(row.left - product.x), row.name).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(person.x - product.x)).toBeLessThanOrEqual(1);
  });

  // The panel is 16 rem at 1280 px and 18 rem at 1440 px.
  for (const width of [1280, 1440]) {
    test(`show the longest role whole beside the gear at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await signInAs(page, "APPROVER");
      await page.goto("/");
      const role = page.locator(".dx-person .truncate").nth(1);
      await expect(role).toHaveText("Management approver");
      expect(await roomBeside(role)).toBeGreaterThanOrEqual(0);
    });
  }

  test("keep the size in the phone menu, with room left to close it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await signInAs(page, "APPROVER");
    await page.goto("/");
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await waitForRows(page, 10);
    const { rows } = await measureWords(page);
    for (const row of rows) {
      expect(row.size, row.name).toBe("20px");
      expect(row.cut, `${row.name} is cut off`).toBe(false);
      expect(row.clear, `${row.name} runs under its count`).toBe(true);
    }
    const sheet = await box(page.getByRole("dialog"));
    expect(sheet.width).toBeLessThanOrEqual(360 - 48);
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
    expect(await roomBeside(name)).toBeGreaterThanOrEqual(0);
    const page_ = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(page_.scroll).toBeLessThanOrEqual(page_.client);
  }

  for (const width of [1280, 1440]) {
    test(`the longest demo name shows whole in the open panel at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await signInAs(page, "WAREHOUSE");
      await page.goto("/");
      await expectNameFits(page);
    });
  }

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
