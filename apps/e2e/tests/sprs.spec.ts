import {
  sprDetailSchema,
  sprListSchema,
  type Role,
  type SprList,
} from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import {
  callAs,
  checkPage,
  expect,
  expectRefused,
  signInAs,
  test,
  untilQuiet,
} from "../src/index.js";

// The list of SPRs (#155, ADR 0135): which SPR waits, where and since when. The
// demo has sample SPRs only, so the number of those that wait for an approver is
// none, and the samples are named beside it. The HTTP tests hold the list and
// each item's page to one answer for all the samples
// (apps/api/test/http/sprs-standing.test.ts). Here one SPR goes its way in the
// browser, and is read where a person reads it.

/** What the Status column says of an SPR that waits for the product manager. */
const WITH_THE_MANAGER =
  /^(?:Suggested|Rejected)\s*Product manager since \d{1,2} \w+ \d{4}$/;
/** And for the approvers. */
const WITH_THE_APPROVERS =
  /^Waiting for approval\s*Management approver since \d{1,2} \w+ \d{4}$/;
/** And of one that waits for nobody: under "Ordered" stands its purchase order. */
const WITH_NOBODY = /^(?:Approved|Ordered\s*PO-\d+)$/;

const menuEntry = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link")
    .filter({ hasText: /^SPRs/ });

/** The Status of each row, from the top, as it is read on a laptop. */
const standings = (page: Page) => page.locator("main tbody tr > :nth-child(3)");

const linkTo = (page: Page, recordNo: string) =>
  page.locator("main").getByRole("link", { name: recordNo, exact: true });

async function listOf(role: Role, query: string): Promise<SprList> {
  const { body } = await callAs(role, "GET", `/sprs?pageSize=200&${query}`);
  return sprListSchema.parse(body);
}

/** Somebody else does something to an SPR, through the API, as their own page does. */
async function meanwhile(role: Role, route: string): Promise<void> {
  const { status } = await callAs(role, "POST", route);
  expect(status, `${role} ${route}`).toBe(200);
}

test("says of each SPR where it stands and since when, the longest wait first, and opens it", async ({
  page,
}) => {
  await signInAs(page, "PRODUCT_MANAGER");
  await page.goto("/");
  await menuEntry(page).click();
  await expect(page).toHaveURL(/\/sprs$/);
  await expect(standings(page).first()).toHaveText(/ since /);

  const said = await standings(page).allInnerTexts();
  const waits = said.filter(
    (words) => WITH_THE_MANAGER.test(words) || WITH_THE_APPROVERS.test(words),
  );
  // Those come first, and the rest of the page is what waits for nobody.
  expect(said.slice(0, waits.length)).toEqual(waits);
  const rest = said.slice(waits.length);
  expect(rest.length).toBeGreaterThan(0);
  expect(rest.filter((words) => !WITH_NOBODY.test(words))).toEqual([]);
  const since = waits.map((words) =>
    Date.parse(words.split(" since ")[1] ?? ""),
  );
  expect(since).toEqual(since.toSorted((a, b) => a - b));
  await checkPage(page);

  const first = page.locator("main tbody").getByRole("link").first();
  const recordNo = (await first.innerText()).trim();
  await first.click();
  await expect(page).toHaveURL(`/sprs/${recordNo}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Stock purchase requisition ${recordNo}`,
  );
  await expect(
    page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "SPRs", exact: true }),
  ).toHaveAttribute("href", "/sprs");
  // The side panel and the path above the page have a link of this name too.
  await page
    .getByRole("main")
    .getByRole("link", { name: "SPRs", exact: true })
    .click();
  await expect(page).toHaveURL(/\/sprs$/);

  // The address that the page of an SPR had before this list.
  await page.goto(`/workflows/sprs/${recordNo}`);
  await expect(page).toHaveURL(`/sprs/${recordNo}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Stock purchase requisition ${recordNo}`,
  );
});

test("tells the approver that only samples wait, and shows them", async ({
  page,
}) => {
  await signInAs(page, "APPROVER");
  await page.goto("/");
  await expect(menuEntry(page)).toHaveText(/^SPRs$/);
  await menuEntry(page).click();
  await expect(page).toHaveURL(/\/sprs\?state=with-approvers$/);

  const head = page.locator("main .ph-title");
  // Another spec may raise one meanwhile, so both sides are read again.
  await expect(async () => {
    const { meta } = await listOf("APPROVER", "state=with-approvers");
    expect(meta.samples).toBeGreaterThan(0);
    expect(meta.total - meta.samples, "nobody raised one of their own").toBe(0);
    await expect(
      head.getByText(`${String(meta.samples)} samples`, { exact: true }),
    ).toBeVisible({ timeout: 1_000 });
    await expect(standings(page)).toHaveCount(meta.samples, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(
    head.locator(".ph-count > [aria-hidden='true']").first(),
  ).toHaveText("0");
  for (const words of await standings(page).allInnerTexts()) {
    expect(words).toMatch(WITH_THE_APPROVERS);
  }
  await checkPage(page);
});

test("a role that may not read an SPR has no entry for them, and is refused the page and the list", async ({
  page,
}) => {
  for (const role of [
    "SYSTEM_ADMIN",
    "WAREHOUSE",
    "FINANCE",
    "LOGISTICS",
  ] as const) {
    await test.step(role, async () => {
      await signInAs(page, role);
      await page.goto("/");
      const nav = page.getByRole("navigation", { name: "Main navigation" });
      await expect(nav.getByRole("link").first()).toBeVisible();
      await expect(menuEntry(page)).toHaveCount(0);
      await page.goto("/sprs");
      await expect(
        page.getByRole("heading", {
          name: "You do not have access",
          exact: true,
        }),
      ).toBeVisible();
      await expectRefused(role, "GET", "/sprs");
    });
  }
});

test("an SPR that is raised and approved stands the same in the list and on its item's page, and an open list follows", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { data: suggested } = await listOf(
    "PRODUCT_MANAGER",
    "state=suggested",
  );
  // The shortest wait: the walks of the help guide take the longest.
  const spr = suggested.at(-1);
  if (!spr) throw new Error("no suggested SPR is left on this stack");
  const { recordNo } = spr;
  const own = await callAs(
    "PRODUCT_MANAGER",
    "GET",
    `/workflows/sprs/${recordNo}`,
  );
  const { raiseTaskId } = sprDetailSchema.parse(
    (own.body as { data: unknown }).data,
  );
  const inTheList = `/sprs?search=${recordNo}`;

  /** Reads where it stands, on the item's page and then in the list. */
  const expectStanding = async (state: string, detail: RegExp) => {
    await page.goto(`/master-data/items/${spr.item.no}`);
    await page.getByText(/^\d+ SPRs?$/).click();
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: recordNo })
        .getByText(state, { exact: true }),
    ).toBeVisible();
    await page.goto(inTheList);
    await expect(standings(page)).toHaveCount(1);
    await expect(standings(page)).toHaveText(detail);
    await expect(
      standings(page).getByText(state, { exact: true }),
    ).toBeVisible();
  };

  await test.step("the product manager raises it", async () => {
    await signInAs(page, "PRODUCT_MANAGER");
    await expectStanding("Suggested", WITH_THE_MANAGER);
    await linkTo(page, recordNo).click();
    await page
      .getByRole("button", { name: "Raise the SPR", exact: true })
      .click();
    await expect(
      page.getByText(`${recordNo} raised and sent to the approvers`, {
        exact: true,
      }),
    ).toBeVisible();
    await expectStanding("Waiting for approval", WITH_THE_APPROVERS);
  });

  await test.step("an approver approves it", async () => {
    await signInAs(page, "APPROVER");
    await page.goto("/sprs?state=with-approvers");
    await linkTo(page, recordNo).click();
    await page
      .getByLabel("Comment", { exact: true })
      .fill("Checked against the stock.");
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(
      page.getByText(`${recordNo} Approved`, { exact: true }),
    ).toBeVisible();
    await expectStanding("Approved", WITH_NOBODY);
  });

  await test.step("the open list follows when both are taken back", async () => {
    const stream = page.waitForRequest("**/api/v1/live");
    await page.goto(inTheList);
    await stream;
    await untilQuiet(page);
    const told = { timeout: 14_000 };
    await meanwhile("APPROVER", `/workflows/sprs/${recordNo}/undo`);
    await expect(standings(page)).toHaveText(WITH_THE_APPROVERS, told);
    await meanwhile(
      "PRODUCT_MANAGER",
      `/workflows/tasks/${String(raiseTaskId)}/undo`,
    );
    await expect(standings(page)).toHaveText(WITH_THE_MANAGER, told);
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the first screen holds SPRs that wait, each with where and since when", async ({
    page,
  }) => {
    await signInAs(page, "APPROVER");
    await page.goto("/sprs");
    const rows = page.locator("main tbody tr");
    await expect(rows.first()).toContainText(/ since /);
    await untilQuiet(page);
    const whole = await rows.evaluateAll(
      (all) =>
        all.filter((row) => row.getBoundingClientRect().bottom <= innerHeight)
          .length,
    );
    expect(whole).toBeGreaterThanOrEqual(3);
    for (let at = 0; at < whole; at += 1) {
      expect(await rows.nth(at).innerText()).toMatch(
        /(?:Suggested|Waiting for approval)\s*(?:Product manager|Management approver) since \d{1,2} \w+ \d{4}/,
      );
    }
    // One cell and the row's menu fill the width: no column stands cut off beside them.
    await expect(page.locator("main thead th:visible")).toHaveText([
      /^SPR/,
      "Row actions",
    ]);
    const list = page.getByRole("region", {
      name: "Stock purchase requisitions, scrollable table",
      exact: true,
    });
    expect(
      await list.evaluate((frame) => frame.scrollWidth - frame.clientWidth),
    ).toBeLessThanOrEqual(1);
  });

  test("the page of an SPR is no wider than the screen, here, on a tablet and where its two columns begin", async ({
    page,
  }) => {
    await signInAs(page, "APPROVER");
    await page.goto("/sprs");
    await page.locator("main tbody").getByRole("link").first().click();
    await expect(
      page.getByRole("heading", { name: "Why this SPR", exact: true }),
    ).toBeVisible();
    await untilQuiet(page);
    for (const width of [390, 820, 1024]) {
      await page.setViewportSize({ width, height: 844 });
      // The shell scrolls inside `main`, so `checkPage`, which measures the
      // document, does not see it.
      await expect
        .poll(
          () =>
            page.locator("main").evaluate((main) => {
              const cards = [...main.querySelectorAll("section")];
              const ends = cards.map(
                (card) => card.getBoundingClientRect().right,
              );
              return {
                across: main.scrollWidth - main.clientWidth,
                past: ends.filter((end) => end > innerWidth).length,
              };
            }),
          { message: `${String(width)} px wide` },
        )
        .toEqual({ across: 0, past: 0 });
    }
  });
});
