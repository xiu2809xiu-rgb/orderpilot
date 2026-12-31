import { readFile } from "node:fs/promises";
import type { Download, Locator, Page } from "@playwright/test";
import {
  expect,
  expectNoAxeFaults,
  expectNoButton,
  expectRefused,
  signInAs,
  slowDownloads,
  test,
  wordsAreCut,
} from "../src/index.js";

// P-94 (#232): an audit pack is asked for where its papers are. It says how many
// it would hold, and comes with that many files and their index.

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

const ORDER = "/orders/SO-0006?tab=documents";
const PLACES = [
  ORDER,
  "/master-data/customers/C-0006",
  "/master-data/vendors/V-0003",
];

const cornerOf = (page: Page) => page.getByRole("region", { name: "Messages" });

/** Opens the More menu of the Orders list. */
async function openMore(page: Page): Promise<void> {
  await page.goto("/orders");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Print" })).toBeVisible();
}

/** The month before this one. This one can be a day old and have no paper. */
async function chooseLastMonth(page: Page, dialog: Locator): Promise<void> {
  await dialog.getByRole("combobox", { name: "Month" }).click();
  await page.getByRole("option").nth(1).click();
}

/** How many papers the dialog says that the pack would hold. */
async function papersOf(dialog: Locator): Promise<number> {
  const says = dialog.getByText(/^[\d,]+ papers?(?:, [\d,]+ orders?)?$/);
  await expect(says).toBeVisible();
  return Number(
    /^[\d,]+/.exec(await says.innerText())?.[0].replaceAll(",", ""),
  );
}

/** The pack that comes: its name, and the names in the list at its end. */
async function packOf(coming: Promise<Download>) {
  const download = await coming;
  const bytes = await readFile(await download.path());
  const end = bytes.length - 22;
  expect(bytes.readUInt32LE(end), "the archive has its end").toBe(0x06054b50);
  let at = bytes.readUInt32LE(end + 16);
  const files = Array.from({ length: bytes.readUInt16LE(end + 10) }, () => {
    const name = at + 46;
    const after = name + bytes.readUInt16LE(at + 28);
    at = after + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
    return bytes.toString("utf8", name, after);
  });
  return { name: download.suggestedFilename(), files };
}

for (const { on, size, role } of [
  { on: "a laptop", size: LAPTOP, role: "SUPPORT" },
  { on: "a phone", size: PHONE, role: "FINANCE" },
] as const) {
  test.describe(`An order's audit pack on ${on}`, () => {
    test.use(size);

    test("comes with as many papers as it said, and an index of them", async ({
      page,
    }) => {
      await signInAs(page, role);
      await page.goto(ORDER);
      await page.getByRole("button", { name: "Audit pack" }).click();
      const dialog = page.getByRole("dialog", {
        name: "Audit pack of SO-0006",
      });
      const papers = await papersOf(dialog);
      expect(papers).toBeGreaterThan(0);
      await expectNoAxeFaults(page, '[role="dialog"]');

      const coming = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Download" }).click();
      await expect(dialog).toBeHidden();
      const { name, files } = await packOf(coming);
      expect(name).toBe("audit-pack-SO-0006.zip");
      expect(files[0]).toBe("Index.pdf");
      expect(files.slice(1)).toHaveLength(papers);
      for (const file of files.slice(1)) {
        expect(file).toMatch(/^SO-0006\/\d\d [^/]+\.pdf$/);
      }
      await expect(
        cornerOf(page).getByText("The audit pack was downloaded."),
      ).toBeVisible();
    });

    test("asks whose papers it is to hold when it is opened from Orders", async ({
      page,
    }) => {
      await signInAs(page, role);
      await openMore(page);
      await page.getByRole("menuitem", { name: "Audit pack" }).click();
      const dialog = page.getByRole("dialog", {
        name: "Audit pack",
        exact: true,
      });
      await expectNoAxeFaults(page, '[role="dialog"]');

      const take = dialog.getByRole("button", { name: "Download" });
      const stood = await take.boundingBox();
      await chooseLastMonth(page, dialog);
      expect(await papersOf(dialog)).toBeGreaterThan(20);
      await expect(
        dialog.getByText(/in the index without a file$/),
      ).toBeVisible();
      expect(await take.boundingBox(), "nothing moves for it").toEqual(stood);

      await dialog.getByRole("radio", { name: "Customer" }).click();
      await dialog.getByRole("combobox", { name: "Customer" }).click();
      await page.keyboard.type("C-0006");
      await page.getByRole("option", { name: /C-0006/ }).click();
      expect(await papersOf(dialog)).toBeGreaterThan(0);
      await expectNoAxeFaults(page, '[role="dialog"]');
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole("button", { name: "More", exact: true }),
      ).toBeFocused();
    });
  });
}

test.describe("A month's audit pack", () => {
  test.use(LAPTOP);

  test("is counted in the corner while it comes, also on the page that is opened meanwhile", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // A sign-in of its own: what another test uploads is no paper of this pack.
    await signInAs(page, "SUPPORT", { fresh: true });
    await openMore(page);
    await page.getByRole("menuitem", { name: "Audit pack" }).click();
    const dialog = page.getByRole("dialog", {
      name: "Audit pack",
      exact: true,
    });
    await chooseLastMonth(page, dialog);
    const papers = await papersOf(dialog);
    expect(papers).toBeGreaterThan(20);

    await slowDownloads(page, 400_000);
    const coming = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download" }).click();
    const corner = cornerOf(page);
    const count = corner.getByText(/^[\d,]+ of [\d,]+ papers$/);
    await expect(count).toBeVisible();
    await expect(count).toContainText(` of ${papers.toLocaleString("en")} p`);
    expect(await wordsAreCut(count)).toBe(false);
    const soFar = async () => Number.parseInt(await count.innerText(), 10);
    const first = await soFar();

    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Customers" })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Customers" }),
    ).toBeVisible();
    await expect.poll(soFar).toBeGreaterThan(first);

    const { name, files } = await packOf(coming);
    expect(name).toMatch(/^audit-pack-\d{4}-\d\d\.zip$/);
    expect(files.slice(1)).toHaveLength(papers);
    await expect(
      corner.getByText("The audit pack was downloaded."),
    ).toBeVisible();
    await expect(count).toHaveCount(0);
  });
});

test.describe("An audit pack is offered", () => {
  test.use(LAPTOP);

  test("where its papers are, to Support", async ({ page }) => {
    await signInAs(page, "SUPPORT");
    for (const place of PLACES) {
      await page.goto(place);
      await expect(
        page.getByRole("button", { name: "Audit pack" }),
      ).toBeVisible();
    }
  });

  test("nowhere to the Warehouse, whom the server refuses too", async ({
    page,
  }) => {
    await signInAs(page, "WAREHOUSE");
    for (const place of PLACES) {
      await page.goto(place);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoButton(page, "Audit pack");
    }
    await openMore(page);
    await expectNoButton(page, "Audit pack", "menuitem");
    const scope = { kind: "order", value: "SO-0006" };
    await expectRefused("WAREHOUSE", "POST", "/audit-packs", scope);
    await expectRefused(
      "WAREHOUSE",
      "GET",
      "/audit-packs/contents?kind=order&value=SO-0006",
    );
  });
});
