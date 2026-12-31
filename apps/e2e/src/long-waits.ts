import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { untilQuiet } from "./quiet.js";

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-table-so-0115.pdf",
);

/**
 * A demo purchase order that the server has not seen: sent twice, it would come
 * back as already stored. `padding` makes it as long as a scan. What stands
 * after the end of a PDF is not read, but a reader begins there, so the last
 * lines are repeated.
 */
async function newOrder(padding: number): Promise<Buffer> {
  const order = await readFile(DEMO_PDF);
  const ending = /startxref\s+\d+\s+%%EOF\s*$/.exec(order.toString("latin1"));
  if (!ending) throw new Error("The demo document has another ending.");
  const more = `\n% ${randomUUID()} ${"-".repeat(padding)}\n${ending[0]}`;
  return Buffer.concat([order, Buffer.from(more, "latin1")]);
}

/** Puts such a file into a file field, and says that it is synthetic. */
async function choose(
  within: Page | Locator,
  field: Locator,
  { name = "customer order.pdf", padding = 0 },
): Promise<void> {
  await field.setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: await newOrder(padding),
  });
  await within
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
}

/**
 * Chooses a new demo order on the upload page, so that Read can be pressed. One
 * sign-in may send ten files an hour.
 */
export async function chooseOrder(
  page: Page,
  file: { name?: string; padding?: number } = {},
): Promise<void> {
  await page.goto("/upload");
  await choose(page, page.locator('input[type="file"]'), file);
}

/**
 * Opens the page of a stored order and its attach dialog, and chooses a new
 * demo order there, so that Attach can be pressed. Returns the dialog.
 */
export async function chooseAttachment(
  page: Page,
  orderNo: string,
  file: { name?: string; padding?: number } = {},
): Promise<Locator> {
  await page.goto(`/orders/${orderNo}`);
  await page.getByRole("button", { name: "Attach a file" }).click();
  const dialog = page.getByRole("dialog", {
    name: `Attach a file to ${orderNo}`,
  });
  await choose(dialog, dialog.getByLabel("File to attach"), file);
  return dialog;
}

async function slowDown(
  page: Page,
  way: "downloadThroughput" | "uploadThroughput",
  bytesPerSecond: number,
): Promise<() => Promise<void>> {
  const browser = await page.context().newCDPSession(page);
  const speed = (limit: number) =>
    browser.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
      [way]: limit,
    });
  await browser.send("Network.enable");
  await speed(bytesPerSecond);
  return async () => {
    await speed(-1);
  };
}

/**
 * From now on the page sends no more than so many bytes a second. What is
 * returned gives it back its speed, also for a file that is on its way.
 */
export const slowUploads = (page: Page, bytesPerSecond: number) =>
  slowDown(page, "uploadThroughput", bytesPerSecond);

/** The same for what the page is sent. */
export const slowDownloads = (page: Page, bytesPerSecond: number) =>
  slowDown(page, "downloadThroughput", bytesPerSecond);

type Step = "done" | "active" | "waiting" | "stopped";

const said = (
  status: string,
  read: Step,
  type: Step,
  fields: Step,
  more = {},
) => ({
  ...more,
  status,
  steps: Object.entries({ stored: "done", read, type, fields }).map(
    ([key, state]) => ({ key, state, startedAt: null, finishedAt: null }),
  ),
});

/** What the server says of a document at each moment of its reading. */
const MOMENTS = {
  waiting: said("UPLOADED", "waiting", "waiting", "waiting"),
  text: said("READING", "active", "waiting", "waiting"),
  pages: said("READING", "active", "waiting", "waiting", {
    vision: { pagesRead: 1, pagesTotal: 4 },
  }),
  type: said("EXTRACTING", "done", "active", "waiting"),
  fields: said("EXTRACTING", "done", "done", "active"),
  stopped: said("FAILED", "done", "done", "stopped", {
    reasonCode: "ai_timed_out",
    canRetry: true,
  }),
};

export type ReadingMoment = keyof typeof MOMENTS;

/** The moments at which a person waits, in the order they come. */
export const WAITING_MOMENTS = [
  "waiting",
  "text",
  "pages",
  "type",
  "fields",
] as const satisfies readonly ReadingMoment[];

/**
 * Tells the page how far a reading is, over the server's own answer: the Mock
 * AI is too quick to be seen. Returns what tells the next moment, and waits
 * until the page has drawn it. With `null` the server speaks for itself again.
 */
export async function tellTheReading(
  page: Page,
): Promise<(moment: ReadingMoment | null) => Promise<void>> {
  let now: ReadingMoment | null = null;
  await page.route(/\/api\/v1\/documents\/[0-9a-f-]{36}$/, async (route) => {
    const moment = now;
    if (route.request().method() !== "GET" || !moment) return route.fallback();
    const answer = await route.fetch();
    const { data } = (await answer.json()) as { data: Record<string, unknown> };
    return route.fulfill({
      response: answer,
      headers: { ...answer.headers(), "x-moment": moment },
      json: { data: { ...data, ...MOMENTS[moment] } },
    });
  });
  return async (moment) => {
    now = moment;
    if (!moment) return;
    // The page asks about once a second, and an answer may be on its way.
    await page.waitForResponse(
      (answer) => answer.headers()["x-moment"] === moment,
    );
    await page.evaluate(
      () =>
        new Promise((drawn) => {
          requestAnimationFrame(() => requestAnimationFrame(drawn));
        }),
    );
  };
}

/**
 * Opens the list of items. An export of it gets its first 200 rows at once, and
 * the rest when what is returned is called.
 */
export async function openItemsAndHoldTheRest(page: Page): Promise<() => void> {
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(/\/api\/v1\/master-data\/items\?/, async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    if (asked.get("pageSize") === "200" && asked.get("page") === "2") {
      await held;
    }
    await route.fallback();
  });
  await page.goto("/master-data/items");
  await expect(page.locator("main tbody tr").first()).toBeVisible();
  await untilQuiet(page);
  return letGo;
}

/** Starts an export of the list that is open. */
export async function exportAsCsv(page: Page): Promise<void> {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Export as CSV" }).click();
}
