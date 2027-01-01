import { randomUUID } from "node:crypto";
import {
  IDEMPOTENCY_KEY_HEADER,
  itemListSchema,
  sprDetailSchema,
  sprDraftResponseSchema,
  sprListSchema,
  vendorListSchema,
  workflowTaskSchema,
  type Role,
  type SprDraftDetail,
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
// browser, and is read where a person reads it. And a draft that the API was
// asked to store is read in both (#155, ADR 0140): no page writes one yet.

/** What the Status column says of an SPR that waits for the product manager. */
const WITH_THE_MANAGER =
  /^(?:Draft|Suggested|Rejected|Approved)\s*Product manager since \d{1,2} \w+ \d{4}$/;
/** And for the approvers. */
const WITH_THE_APPROVERS =
  /^Waiting for approval\s*Management approver since \d{1,2} \w+ \d{4}$/;
/**
 * And of one that waits for nobody. Under "Ordered" stands its purchase order,
 * once Business Central has one. The next two are of an order that went on
 * without it, which another spec may have done, and the last is a draft that
 * was given up.
 */
const WITH_NOBODY = /^(?:Ordered\s*(?:PO-\d+)?|Suggested|Approved|Void)$/;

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

/** The product manager's task to place the vendor PO of the SPR for this order. */
async function vendorPoTask(orderNo: string | null): Promise<string> {
  const { body } = await callAs(
    "PRODUCT_MANAGER",
    "GET",
    "/workflows/tasks?kind=PLACE_VENDOR_PO&pageSize=200",
  );
  const task = workflowTaskSchema
    .array()
    .parse((body as { data: unknown }).data)
    .find((one) => one.orderNo === orderNo);
  if (!task) throw new Error(`no vendor PO to place for ${String(orderNo)}`);
  return task.id;
}

/** Stores the draft of an SPR for the first item and the first vendor there are. */
async function startDraft(): Promise<SprDraftDetail> {
  const firstOf = (list: string) =>
    callAs("PRODUCT_MANAGER", "GET", `/master-data/${list}?pageSize=1`);
  const [item] = itemListSchema.parse((await firstOf("items")).body).data;
  const [vendor] = vendorListSchema.parse((await firstOf("vendors")).body).data;
  const { status, body } = await callAs(
    "PRODUCT_MANAGER",
    "POST",
    "/sprs",
    {
      itemNo: item?.no,
      vendorNo: vendor?.no,
      quantity: "5",
      reason: "",
      needBy: null,
    },
    undefined,
    { [IDEMPOTENCY_KEY_HEADER]: randomUUID() },
  );
  expect(status, JSON.stringify(body)).toBe(201);
  return sprDraftResponseSchema.parse(body).data;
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
  await checkPage(page);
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
  // It gave its place to the new one, so Back is the page before, in one step.
  await page.goBack();
  await expect(page).toHaveURL(/\/sprs$/);
  await expect(standings(page).first()).toBeVisible();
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

test("an SPR that is raised, approved and ordered stands the same in the list and on its item's page, and an open list follows", async ({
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
  const { raiseTaskId, orderNo } = sprDetailSchema.parse(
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
    await expectStanding("Approved", WITH_THE_MANAGER);
  });

  const toPlace = `/workflows/tasks/${await vendorPoTask(orderNo)}`;
  await test.step("the product manager marks its vendor PO as placed", async () => {
    await meanwhile("PRODUCT_MANAGER", `${toPlace}/complete`);
    await expectStanding("Ordered", /^Ordered$/);
  });

  await test.step("the open list follows when all three are taken back", async () => {
    const stream = page.waitForRequest("**/api/v1/live");
    await page.goto(inTheList);
    await stream;
    await untilQuiet(page);
    const told = { timeout: 14_000 };
    await meanwhile("PRODUCT_MANAGER", `${toPlace}/undo`);
    await expect(standings(page)).toHaveText(/^Approved/, told);
    await meanwhile("APPROVER", `/workflows/sprs/${recordNo}/undo`);
    await expect(standings(page)).toHaveText(WITH_THE_APPROVERS, told);
    await meanwhile(
      "PRODUCT_MANAGER",
      `/workflows/tasks/${String(raiseTaskId)}/undo`,
    );
    await expect(standings(page)).toHaveText(WITH_THE_MANAGER, told);
  });
});

test("a stored draft stands in the list and on its item's page, leads nowhere, and an open list follows when it is given up", async ({
  page,
}) => {
  const { recordNo, item } = await startDraft();
  const row = page.getByRole("row").filter({ hasText: recordNo });
  await signInAs(page, "PRODUCT_MANAGER");

  await test.step("the item's page has it", async () => {
    await page.goto(`/master-data/items/${item.no}`);
    await page.getByText(/^\d+ SPRs?$/).click();
    await expect(row.getByText("Draft", { exact: true })).toBeVisible();
    await expect(row.getByRole("link")).toHaveCount(0);
  });

  const stream = page.waitForRequest("**/api/v1/live");
  await page.goto(`/sprs?search=${recordNo}`);
  await stream;
  await test.step("the list says who has it, and has no page to open", async () => {
    await expect(standings(page)).toHaveText(
      /^Draft\s*Product manager since \d{1,2} \w+ \d{4}$/,
    );
    await expect(row.getByText(recordNo, { exact: true })).toBeVisible();
    await expect(row.getByRole("link")).toHaveCount(0);
    await expect(row.getByRole("button")).toHaveCount(0);
    await standings(page).click();
    await expect(page).toHaveURL(`/sprs?search=${recordNo}`);
    await checkPage(page);
  });

  await test.step("it is given up, and the open list says so", async () => {
    await untilQuiet(page);
    const { status } = await callAs(
      "PRODUCT_MANAGER",
      "POST",
      `/sprs/${recordNo}/void`,
      { version: 1, reason: "Started by a test" },
    );
    expect(status).toBe(200);
    await expect(standings(page)).toHaveText(/^Void$/, { timeout: 14_000 });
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
        /(?:Draft|Suggested|Waiting for approval|Rejected|Approved)\s*(?:Product manager|Management approver) since \d{1,2} \w+ \d{4}/,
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
      // With the width, because the browser takes a new one in its own time.
      await expect
        .poll(() =>
          page.locator("main").evaluate((main) => {
            const cards = [...main.querySelectorAll("section")];
            const ends = cards.map(
              (card) => card.getBoundingClientRect().right,
            );
            return {
              width: innerWidth,
              across: main.scrollWidth - main.clientWidth,
              past: ends.filter((end) => end > innerWidth).length,
            };
          }),
        )
        .toEqual({ width, across: 0, past: 0 });
    }
  });
});
