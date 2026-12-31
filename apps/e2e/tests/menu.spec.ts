import { ROLE_LABELS, ROLES } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { expect, expectRealPage, signInAs, test } from "../src/index.js";

// P-39: each role's menu holds only real pages. For every role this follows
// every menu entry and every place Ctrl+K offers, and checks that each lands
// on a real page. A menu entry added by a later story is covered with no edit
// here, because the entries are read from the page.

/** The section of Settings that holds the glossary, which the palette lists too. */
const HELP_ADDRESS = "/settings?section=help";

/**
 * The address of every place the panel and the palette share, once each: the
 * links of the menu, then Settings (the gear beside the account button, outside
 * the menu) and Help and words (a section of Settings, which the panel no
 * longer has a row for, so the palette is where it is listed).
 */
async function menuAddresses(page: Page): Promise<string[]> {
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.getByRole("link").first()).toBeVisible();
  const hrefs = await nav
    .getByRole("link")
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute("href") ?? ""),
    );
  const gear = page.locator("a.dx-gear");
  await expect(gear).toHaveAttribute("href", "/settings");
  const settings = (await gear.getAttribute("href")) ?? "";
  return [...new Set([...hrefs, settings, HELP_ADDRESS])];
}

async function openPalette(page: Page) {
  await page.goto("/");
  await expect(page.locator("main")).toBeVisible();
  await page.keyboard.press("Control+K");
  const places = page.getByRole("group", { name: "Go to" });
  await expect(places).toBeVisible();
  return places.getByRole("option");
}

for (const role of ROLES) {
  test(`${ROLE_LABELS[role]}: every menu entry and every Ctrl+K place opens a real page`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await signInAs(page, role);
    await page.goto("/");
    const addresses = await menuAddresses(page);
    // Home and Settings at the least, for every role.
    expect(addresses).toContain("/");
    expect(addresses).toContain("/settings");

    for (const address of addresses) {
      await test.step(`menu: ${address}`, async () => {
        await page.goto(address);
        await expectRealPage(page, address);
      });
    }

    const paths = new Set(
      addresses.map((address) => new URL(address, "http://x").pathname),
    );
    const places = await openPalette(page);
    const count = await places.count();
    // Every entry of the menu is a place in the palette.
    expect(count).toBe(addresses.length);
    await page.keyboard.press("Escape");

    for (let index = 0; index < count; index += 1) {
      const option = (await openPalette(page)).nth(index);
      const name = (await option.innerText()).trim();
      await test.step(`palette: ${name}`, async () => {
        await option.click();
        await expectRealPage(page);
        // The palette goes where the menu goes, and nowhere else.
        expect(paths, `where "${name}" landed`).toContain(
          new URL(page.url()).pathname,
        );
      });
    }
  });
}

const WINDOWS = [
  { where: "on a laptop", use: { viewport: { width: 1440, height: 900 } } },
  {
    where: "on a phone",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

for (const { where, use } of WINDOWS) {
  test.describe(`the search window ${where}`, () => {
    test.use(use);

    test("its close button stands beside the field, and level with it", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      await openPalette(page);
      const search = page.getByRole("dialog", { name: "Command palette" });
      // The two are measured one after the other, and the window can still be
      // moving to its place: again, until it stands still.
      await expect(async () => {
        const close = await search
          .getByRole("button", { name: "Close" })
          .boundingBox();
        const field = await search.getByRole("combobox").boundingBox();
        if (!close || !field) throw new Error("the window is not drawn");
        expect(field.x + field.width).toBeLessThanOrEqual(close.x);
        const apart = close.y + close.height / 2 - (field.y + field.height / 2);
        expect(Math.abs(apart)).toBeLessThanOrEqual(1);
      }).toPass({ timeout: 10_000 });
    });
  });
}

// A page that is not built has no address: it is the same not-found page as
// any unknown one, never a placeholder.
for (const path of ["/mapping", "/constellation"]) {
  test(`${path} is not found while it is not built`, async ({ page }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
  });
}
