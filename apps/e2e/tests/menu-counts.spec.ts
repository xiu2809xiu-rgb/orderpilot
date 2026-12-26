import { orderSourceOf } from "@orderpilot/shared";
import type { Locator, Page } from "@playwright/test";
import {
  callAs,
  checkPage,
  expect,
  signInAs,
  submitNewOrder,
  test,
} from "../src/index.js";

// Issue #703: the numbers in the side menu are of stored records, each is the
// number of the page it opens, and they change without a reload. The demo's own
// orders (SO-0001) are samples: they are named beside a number, never in it.

/** The first number in what an element shows. An entry with nothing waiting shows none, which is 0. */
async function numberIn(target: Locator): Promise<number> {
  const found = /\d+/.exec(await target.innerText());
  return Number(found?.[0] ?? "0");
}

const menuSays = (page: Page, entry: string) =>
  numberIn(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link")
      .filter({ hasText: entry }),
  );

const headSays = (page: Page) =>
  numberIn(page.locator("main .ph-title .ph-count > [aria-hidden='true']"));

const tileSays = (page: Page, tile: string) =>
  numberIn(
    page
      .getByRole("region", { name: "Your numbers" })
      .getByRole("link")
      .filter({ hasText: tile }),
  );

test.describe("The numbers in the side menu (#703)", () => {
  test("count stored records only, and the page names the samples it lists besides", async ({
    page,
  }) => {
    // Told apart here by the order's number, not by what the server was asked for.
    const all = await callAs(
      "SUPPORT",
      "GET",
      "/exceptions?state=OPEN&pageSize=200",
    );
    const rows = (all.body as { data: { orderNo: string }[] }).data;
    const samples = rows.filter(
      (row) => orderSourceOf(row.orderNo) === "sample",
    ).length;
    expect(samples, "the demo has sample exceptions").toBeGreaterThan(0);

    await signInAs(page, "SUPPORT");
    await page.goto("/exceptions");
    await expect(
      page
        .locator("main .ph-title")
        .getByText(`${String(samples)} samples`, { exact: true }),
    ).toBeVisible();
    expect(await headSays(page)).toBe(rows.length - samples);
    await expect
      .poll(() => menuSays(page, "Exceptions"))
      .toBe(rows.length - samples);
    await checkPage(page);
  });

  test("are the number of the page and of Home's tile, and follow another person's work without a reload", async ({
    page,
  }) => {
    const first = await submitNewOrder();
    // The page's own clock, so that half a minute of waiting takes no time.
    await page.clock.install();
    await signInAs(page, "PRODUCT_MANAGER");
    await page.goto("/workflows");
    await expect(page.locator("main").getByText(first).first()).toBeVisible();
    await expect(async () => {
      const head = await headSays(page);
      expect(head).toBeGreaterThan(0);
      expect(await menuSays(page, "My tasks")).toBe(head);
    }).toPass();
    const before = await menuSays(page, "My tasks");

    // Support submits another order while this page stays open.
    const second = await submitNewOrder();
    await page.clock.fastForward("00:31");
    await expect(page.locator("main").getByText(second).first()).toBeVisible();
    await expect(async () => {
      const head = await headSays(page);
      expect(head).toBeGreaterThan(before);
      expect(await menuSays(page, "My tasks")).toBe(head);
    }).toPass();

    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Home" })
      .click();
    await expect(async () => {
      const tile = await tileSays(page, "My tasks");
      expect(tile).toBeGreaterThan(before);
      expect(await menuSays(page, "My tasks")).toBe(tile);
    }).toPass();
  });
});
