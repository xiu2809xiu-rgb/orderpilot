import type { Locator, Page } from "@playwright/test";
import {
  expect,
  glideAt,
  holdGlides,
  signInAs,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// Movement that tells a person something (#729). A picture stands still, so each
// movement is held and taken at a few moments of its way, from first to last.

test.use({ reducedMotion: "no-preference" });

/** Shares of the time a highlight takes: where it sets off, twice on its way, and where it ends. */
const MOMENTS = [0, 0.15, 0.32, 1];

async function openPage(page: Page, address: string) {
  await signInAs(page, "SUPPORT");
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

type Picture = (
  name: string,
  part?: Locator,
  options?: { held?: boolean },
) => Promise<void>;

/** The highlight of a strip at each moment, once a person has picked another entry. */
async function takeTheWay(
  page: Page,
  picture: Picture,
  name: string,
  strip: Locator,
  picked: Locator,
  part = strip,
) {
  await holdGlides(strip);
  await picked.press("Enter");
  await glideAt(strip, 0);
  await untilQuiet(page);
  // The keyboard's line would be all a small picture shows.
  await picked.evaluate((element) => {
    (element as HTMLElement).blur();
  });
  for (const [index, moment] of MOMENTS.entries()) {
    await glideAt(strip, moment);
    await picture(`${name}-${String(index + 1)}`, part, { held: true });
  }
}

test.describe("on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the side menu", async ({ page, picture }) => {
    await openPage(page, "/");
    const strip = page.locator(".dx-groups");
    await takeTheWay(
      page,
      picture,
      "glide-menu-1440",
      strip,
      strip.getByRole("link", { name: /^Orders/ }),
      page.locator(".dx-side-box"),
    );
  });

  test("the tabs of Orders", async ({ page, picture }) => {
    await openPage(page, "/orders");
    const strip = page.getByRole("tablist", { name: "Views" });
    await takeTheWay(
      page,
      picture,
      "glide-orders-1440",
      strip,
      strip.getByRole("tab", { name: /^Held up/ }),
    );
  });

  test("the open records", async ({ page, picture }) => {
    for (const no of ["C-0003", "C-0001", "C-0002"]) {
      await openPage(page, `/master-data/customers/${no}`);
    }
    const strip = page
      .getByRole("navigation", { name: "Open records" })
      .getByRole("list");
    await takeTheWay(
      page,
      picture,
      "glide-records-1440",
      strip,
      strip.getByRole("link", { name: /C-0003/ }),
    );
  });
});

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("the menu of Settings", async ({ page, picture }) => {
    await openPage(page, "/settings");
    const strip = page.getByRole("navigation", { name: "Settings sections" });
    await takeTheWay(
      page,
      picture,
      "glide-settings-390",
      strip,
      strip.getByRole("link", { name: "Privacy" }),
    );
  });
});
