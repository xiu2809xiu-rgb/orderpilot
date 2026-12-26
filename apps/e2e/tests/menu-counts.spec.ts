import { orderSourceOf, taskSourceOf, type Role } from "@orderpilot/shared";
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
// An open list puts its own size into the menu's number, so each number is read
// first on a page that does not list those records: there the menu has only what
// it asked for itself. That is Home for the exceptions, and Items for the tasks.
// The live updates tell of a change within seconds (live-updates.spec.ts). They
// are cut off in the test that waits, so that it proves the way without them.

/** The first number in what an element shows. An entry with nothing waiting shows none, which is 0. */
async function numberIn(target: Locator): Promise<number> {
  const found = /\d+/.exec(await target.innerText({ timeout: 5_000 }));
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

const tileNamed = (page: Page, tile: string) =>
  page
    .getByRole("region", { name: "Your numbers" })
    .getByRole("link")
    .filter({ hasText: tile });

const tileSays = (page: Page, tile: string) =>
  numberIn(tileNamed(page, tile).locator(".fs-28"));

const openFromMenu = (page: Page, entry: string) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link")
    .filter({ hasText: entry })
    .click();

/** A role's tasks of stored orders and of the samples, told apart here by the order's number. */
async function tasksOf(
  role: Role,
): Promise<{ stored: number; samples: number }> {
  const all = await callAs(role, "GET", "/workflows/tasks?pageSize=200");
  const rows = (all.body as { data: { orderNo: string | null }[] }).data;
  const stored = rows.filter((row) => taskSourceOf(row) === "stored").length;
  return { stored, samples: rows.length - stored };
}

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
    const named = `${String(samples)} samples`;

    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const tile = tileNamed(page, "Open exceptions");
    await expect(tile.getByText(named)).toBeVisible();
    expect(await tileSays(page, "Open exceptions")).toBe(rows.length - samples);
    expect(await menuSays(page, "Exceptions")).toBe(rows.length - samples);

    await openFromMenu(page, "Exceptions");
    await expect(
      page.locator("main .ph-title").getByText(named, { exact: true }),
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
    await page.route("**/api/v1/live", (route) => route.abort());
    // The page's own clock, so that half a minute of waiting takes no time.
    await page.clock.install();
    await signInAs(page, "PRODUCT_MANAGER");
    await page.goto("/master-data/items");
    // A jump of the clock also ends the requests on their way, so none before the page is there.
    await expect(page.locator("main tbody tr").first()).toBeVisible();
    // Another spec may submit an order at any moment, so both sides are asked again.
    await expect(async () => {
      const { stored, samples } = await tasksOf("PRODUCT_MANAGER");
      const menu = await menuSays(page, "My tasks");
      if (menu !== stored) await page.clock.fastForward("00:31");
      expect(samples, "the demo has sample tasks").toBeGreaterThan(0);
      expect(stored).toBeGreaterThan(0);
      expect(menu).toBe(stored);
    }).toPass({ timeout: 20_000 });

    await openFromMenu(page, "Home");
    await expect(tileNamed(page, "My tasks")).toBeVisible();
    await expect(async () => {
      const { stored } = await tasksOf("PRODUCT_MANAGER");
      const menu = await menuSays(page, "My tasks");
      const tile = await tileSays(page, "My tasks");
      if (menu !== stored) await page.clock.fastForward("00:31");
      expect(menu).toBe(stored);
      expect(tile).toBe(stored);
    }).toPass({ timeout: 20_000 });

    await openFromMenu(page, "My tasks");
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

    await openFromMenu(page, "Home");
    await expect(async () => {
      const tile = await tileSays(page, "My tasks");
      expect(tile).toBeGreaterThan(before);
      expect(await menuSays(page, "My tasks")).toBe(tile);
    }).toPass();
  });
});
