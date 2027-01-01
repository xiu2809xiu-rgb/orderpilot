import type { Role } from "@orderpilot/shared";
import type { Page, Response } from "@playwright/test";
import {
  expect,
  expectNoAxeFaults,
  signInAs,
  test,
  wordsAreCut,
} from "../src/index.js";

// Layout pass 1, part B (issue #541): the list pages share one head and
// one toolbar row, Export and Print sit in a More menu, and the controls are
// 36 px on a pointer and 44 px on touch. jsdom has no layout, so this is
// measured in a browser, from bounding boxes (plus or minus 1 px for the
// rounding of CI's Chromium).

interface ListPage {
  name: string;
  path: string;
  role: Role;
  /** The request whose `meta.total` the head's count must equal; none for a page with no count. */
  list: RegExp | null;
  /** At least one pill in the title row. */
  pill: boolean;
  /** The toolbar has a More menu. */
  more: boolean;
  /** The role may create here, so the head holds exactly one primary button. */
  primary: boolean;
}

const PAGES: readonly ListPage[] = [
  {
    name: "Orders",
    path: "/orders",
    role: "SUPPORT",
    list: /\/api\/v1\/orders(\?|$)/,
    pill: false,
    more: true,
    primary: true,
  },
  {
    name: "Customers",
    path: "/master-data/customers",
    role: "SUPPORT",
    list: /\/api\/v1\/master-data\/customers(\?|$)/,
    pill: true,
    more: true,
    primary: false,
  },
  {
    name: "Items",
    path: "/master-data/items",
    role: "SUPPORT",
    list: /\/api\/v1\/master-data\/items(\?|$)/,
    pill: true,
    more: true,
    primary: false,
  },
  {
    name: "Vendors",
    path: "/master-data/vendors",
    role: "SUPPORT",
    list: /\/api\/v1\/master-data\/vendors(\?|$)/,
    pill: true,
    more: true,
    primary: false,
  },
  {
    name: "SPRs",
    path: "/sprs",
    role: "SUPPORT",
    list: /\/api\/v1\/sprs(\?|$)/,
    pill: false,
    more: true,
    primary: false,
  },
  {
    name: "Exceptions",
    path: "/exceptions",
    role: "SUPPORT",
    list: /\/api\/v1\/exceptions(\?|$)/,
    pill: true,
    more: false,
    primary: false,
  },
  {
    name: "My tasks",
    path: "/workflows",
    role: "SUPPORT",
    list: /\/api\/v1\/workflows\/tasks(\?|$)/,
    pill: true,
    more: false,
    primary: false,
  },
  {
    name: "Audit",
    path: "/audit",
    role: "SYSTEM_ADMIN",
    list: /\/api\/v1\/audit\/events(\?|$)/,
    pill: true,
    more: false,
    primary: false,
  },
  {
    name: "Role matrix",
    path: "/governance?tab=matrix",
    role: "SYSTEM_ADMIN",
    list: null,
    pill: false,
    more: false,
    primary: false,
  },
];

function pageNamed(name: string): ListPage {
  const found = PAGES.find((entry) => entry.name === name);
  if (!found) throw new Error(`no page named ${name}`);
  return found;
}

const TOLERANCE = 1;

/** What a list's answer says about its size. */
interface ListSize {
  /** The stored records: the number beside the title. */
  readonly records: number;
  /** The demo's samples, which the head names apart (#703). */
  readonly samples: number;
}

function sizeOf(url: string, body: unknown): ListSize {
  const { data, meta } = body as {
    data: { source?: string }[];
    meta: { total: number; samples?: number };
  };
  // Orders mark each of their rows, and the page asks for all of them at once.
  // Tasks and exceptions say how many samples match, whatever was asked for.
  const samples =
    meta.samples ?? data.filter((row) => row.source === "sample").length;
  const storedOnly = new URL(url).searchParams.get("source") === "stored";
  return { records: storedOnly ? meta.total : meta.total - samples, samples };
}

async function open(
  page: Page,
  entry: ListPage,
): Promise<ListSize | undefined> {
  await signInAs(page, entry.role);
  const listed = entry.list
    ? page.waitForResponse(
        (response: Response) =>
          response.request().method() === "GET" &&
          entry.list?.test(response.url()) === true &&
          response.ok(),
      )
    : null;
  await page.goto(entry.path);
  await expect(page.locator("main h1").first()).toBeVisible();
  if (!listed) return undefined;
  const answer = await listed;
  return sizeOf(answer.url(), await answer.json());
}

/** The controls of the head's buttons and the toolbar's tools, measured. */
async function toolHeights(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const seen = new Set<Element>();
    const heights: number[] = [];
    const pick = ".dx-page-actions :is(button, a)[data-slot='button']";
    // Orders' own two are triggers, of its Filters panel and of More, so their
    // slots have other names; its search stands in the same row.
    const tools =
      ".dt-tools [data-slot='button'], .lp-tools [data-slot='button'], .od-toolbar :is(button, input)";
    for (const el of document.querySelectorAll(`main ${pick}, main ${tools}`)) {
      if (seen.has(el)) continue;
      seen.add(el);
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) heights.push(box.height);
    }
    return heights;
  });
}

test.describe("One head and one toolbar row", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const entry of PAGES) {
    test(`${entry.name}: the head has one title, its count and its pill`, async ({
      page,
    }) => {
      const size = await open(page, entry);
      await expect(page.locator("main h1")).toHaveCount(1);
      const title = page.locator("main .ph-title").first();
      await expect(title).toBeVisible();
      const pills = await title.locator("[data-kind]").count();
      expect(pills).toBeLessThanOrEqual(1);
      if (entry.pill) expect(pills).toBe(1);
      if (size) {
        // The number is the list request's own total, not a count of something else.
        await expect(
          title.locator(".ph-count > [aria-hidden='true']"),
        ).toHaveText(size.records.toLocaleString("en"));
        if (size.samples > 0) {
          await expect(
            title.getByText(
              `${String(size.samples)} ${size.samples === 1 ? "sample" : "samples"}`,
              { exact: true },
            ),
          ).toBeVisible();
        }
        // A list that holds nothing would show a stale "0" as happily as a true one.
        if (entry.name !== "My tasks") {
          expect(size.records + size.samples).toBeGreaterThan(0);
        }
      } else {
        await expect(title.locator(".ph-count")).toHaveCount(0);
      }
      const primaries = await page
        .locator("main [data-slot='button'][data-variant='default']")
        .evaluateAll(
          (els) =>
            els.filter((el) => el.getBoundingClientRect().width > 0).length,
        );
      if (entry.primary) expect(primaries).toBe(1);
      else expect(primaries).toBeLessThanOrEqual(1);
    });

    test(`${entry.name}: no Export or Print button, and the tools are 36 px`, async ({
      page,
    }) => {
      await open(page, entry);
      await expect(
        page.getByRole("button", { name: /^(Export|Print)$/ }),
      ).toHaveCount(0);
      if (entry.more) {
        await expect(
          page.getByRole("button", { name: "More", exact: true }),
        ).toBeVisible();
      }
      const heights = await toolHeights(page);
      for (const height of heights) {
        expect(Math.abs(height - 36)).toBeLessThanOrEqual(TOLERANCE);
      }
    });
  }

  test("Orders: the buttons sit on the title's row, centred on it", async ({
    page,
  }) => {
    await open(page, pageNamed("Orders"));
    const heading = page.locator("main h1").first();
    const uploadLink = page.getByRole("link", { name: "Upload a PO" });
    const createLink = page.getByRole("link", { name: /^New order/ });
    // Measured only once all three are drawn: a box is null while hidden.
    for (const part of [heading, uploadLink, createLink]) {
      await expect(part).toBeVisible();
    }
    const title = await heading.boundingBox();
    const upload = await uploadLink.boundingBox();
    const create = await createLink.boundingBox();
    if (!title || !upload || !create) throw new Error("the head is not drawn");
    const middle = (box: { y: number; height: number }) =>
      box.y + box.height / 2;
    expect(Math.abs(middle(upload) - middle(title))).toBeLessThanOrEqual(4);
    expect(Math.abs(middle(create) - middle(title))).toBeLessThanOrEqual(4);
    // The one primary is the last of the head's buttons.
    expect(create.x).toBeGreaterThan(upload.x);
  });
});

test.describe("The same, on touch at 390 px", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  for (const entry of PAGES) {
    test(`${entry.name}: the tools are 44 px, nothing is cut off`, async ({
      page,
    }) => {
      await open(page, entry);
      const heights = await toolHeights(page);
      for (const height of heights) {
        expect(Math.abs(height - 44)).toBeLessThanOrEqual(TOLERANCE);
      }
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      if (entry.pill) {
        // The pill's words wrap inside it: the pill is not wider than the head.
        const pill = page.locator("main .ph-title [data-kind]").first();
        await expect(pill).toBeVisible();
        const box = await pill.boundingBox();
        if (!box) throw new Error("the pill is not drawn");
        expect(box.x + box.width).toBeLessThanOrEqual(391);
      }
    });
  }

  // The headings of this list are wider than a phone, and so is a cell across all of them.
  test("Vendors: what a search did not find is said in full, and stays when the table is scrolled", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/master-data/vendors?search=nothing+like+this");
    const words = page.getByText(
      "Change or clear the search and filters to see more.",
    );
    await expect(words).toBeVisible();
    const table = page.getByRole("region", { name: /, scrollable table$/ });
    expect(
      await table.evaluate((frame) => frame.scrollWidth - frame.clientWidth),
    ).toBeGreaterThan(20);
    // The grey rows it loads with are wider: their room is given back, so
    // nobody can scroll past the last column.
    await expect
      .poll(() =>
        table.evaluate(
          (frame) =>
            frame.scrollWidth -
            (frame.querySelector("table")?.offsetWidth ?? 0),
        ),
      )
      .toBeLessThanOrEqual(1);
    expect(await wordsAreCut(words)).toBe(false);
    await table.evaluate((frame) => {
      frame.scrollLeft = frame.scrollWidth;
    });
    expect(await wordsAreCut(words)).toBe(false);
  });
});

// Under 1200px the bar sits higher (the toasts go under it), and on a phone it
// wraps to two rows: each width needs its own room at the end of the list.
for (const size of [
  { width: 390, height: 844, hasTouch: true },
  { width: 1024, height: 768, hasTouch: false },
]) {
  test.describe(`The Orders bulk bar at ${String(size.width)} px`, () => {
    test.use({
      hasTouch: size.hasTouch,
      viewport: { width: size.width, height: size.height },
    });

    test("a ticked row leaves the pagination clear of the floating bar", async ({
      page,
    }) => {
      await open(page, pageNamed("Orders"));
      const rows = page.getByRole("checkbox", { name: /^Select (?!all)/ });
      await expect(rows.first()).toBeVisible();
      await rows.first().check();
      const bar = page.getByRole("group", {
        name: "Actions for the ticked orders",
      });
      await expect(bar).toBeVisible();
      // Ticking a row also opens the order's log above the pagination, and the
      // log grows when its entries arrive. A scroll before that ends too high,
      // with the pagination pushed under the bar.
      const log = page.getByRole("region", { name: /^Operation log: / });
      await expect(log).toBeVisible();
      await expect(log.getByRole("status")).toHaveCount(0);
      // Scroll whatever holds the list all the way down.
      await page.locator(".od-foot").evaluate((foot) => {
        for (let node: Element | null = foot; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (
            /(auto|scroll)/.test(style.overflowY) &&
            node.scrollHeight > node.clientHeight
          ) {
            node.scrollTop = node.scrollHeight;
          }
        }
        window.scrollTo(0, document.documentElement.scrollHeight);
      });
      const foot = await page.locator(".od-foot").boundingBox();
      const box = await bar.boundingBox();
      if (!foot || !box)
        throw new Error("the pagination or the bar is not drawn");
      expect(foot.y + foot.height).toBeLessThanOrEqual(box.y + TOLERANCE);
    });
  });
}

test.describe("The More menu on Items, by keyboard", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Enter opens it on the first item, End reaches Print, Esc returns to More", async ({
    page,
  }) => {
    await open(page, pageNamed("Items"));
    await expect(page.locator("main tbody tr").first()).toBeVisible();
    const more = page.getByRole("button", { name: "More", exact: true });
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("menuitem", { name: "Export as CSV" }),
    ).toBeFocused();
    await page.keyboard.press("End");
    await expect(
      page.getByRole("menuitem", { name: "Print", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
  });

  test("Enter on Export as CSV downloads a file", async ({ page }) => {
    await open(page, pageNamed("Items"));
    await expect(page.locator("main tbody tr").first()).toBeVisible();
    await page.getByRole("button", { name: "More", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("menuitem", { name: "Export as CSV" }),
    ).toBeFocused();
    const download = page.waitForEvent("download");
    await page.keyboard.press("Enter");
    expect((await download).suggestedFilename()).toMatch(/\.csv$/);
  });

  test("Enter on Print attaches the print frame", async ({ page }) => {
    await open(page, pageNamed("Items"));
    await expect(page.locator("main tbody tr").first()).toBeVisible();
    await page.getByRole("button", { name: "More", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("End");
    await expect(
      page.getByRole("menuitem", { name: "Print", exact: true }),
    ).toBeFocused();
    const attached = page.waitForEvent("frameattached");
    await page.keyboard.press("Enter");
    expect((await attached).parentFrame()).toBe(page.mainFrame());
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`axe passes with the menu open in ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, pageNamed("Items"));
      await expect(page.locator("main tbody tr").first()).toBeVisible();
      await page.getByRole("button", { name: "More", exact: true }).click();
      await expect(
        page.getByRole("menuitem", { name: "Export as CSV" }),
      ).toBeVisible();
      await expectNoAxeFaults(page, "[role=menu]", undefined, {
        menuOpen: true,
      });
    });
  }

  test("a blocked item of More on Orders is muted but still readable (4.5:1)", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    // Hold the orders back until the check is done, so the menu cannot change
    // underneath axe, and release them explicitly.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/api\/v1\/orders(\?|$)/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/orders");
    await page.getByRole("button", { name: "More", exact: true }).click();
    const csv = page.getByRole("menuitem", { name: "Export as CSV" });
    await expect(csv).toHaveAttribute("aria-disabled", "true");
    // axe judges no words of a blocked item, as WCAG asks nothing of them. So
    // the item keeps its looks and says for a moment that it is not blocked.
    await csv.evaluate((item) => {
      const { color, opacity } = getComputedStyle(item);
      item.style.color = color;
      item.style.opacity = opacity;
      item.removeAttribute("aria-disabled");
    });
    await expectNoAxeFaults(page, "[role=menu]", undefined, { menuOpen: true });
    release();
  });
});
