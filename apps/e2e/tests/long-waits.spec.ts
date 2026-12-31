import { readFile } from "node:fs/promises";
import type { Download, Locator, Page, Request } from "@playwright/test";
import {
  chooseAttachment,
  chooseOrder,
  expect,
  expectNoAxeFaults,
  exportAsCsv,
  openItemsAndHoldTheRest,
  signInAs,
  slowUploads,
  storeNewDraft,
  tellTheReading,
  test,
  untilQuiet,
  WAITING_MOMENTS,
  wordsAreCut,
} from "../src/index.js";

// Issue #729: a wait that is long enough to ask how far it is has a bar, which
// fills only by what is done. One card follows a purchase order from the press
// until it is read, and the corner says how many rows of an export are in.

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};
const BOTH = [
  { name: "a laptop", size: LAPTOP },
  { name: "a phone", size: PHONE },
];

/** As long as a scan. */
const SCAN = 240_000;
/** Bytes a second: a scan takes about four seconds, or half a minute. */
const SLOW = 64_000;
const VERY_SLOW = 8_000;

const readOf = (page: Page) =>
  page.getByRole("button", { name: "Read with Spark" });

const cardOf = (page: Page) =>
  page.getByRole("region", { name: "customer order.pdf", exact: true });

const cornerOf = (page: Page) => page.getByRole("region", { name: "Messages" });

const barOf = (page: Page) =>
  page.getByRole("progressbar", { name: "Reading customer order.pdf" });

/** Whether this is the file on its way to the server. */
const isTheFile = (request: Request) =>
  request.method() === "POST" &&
  new URL(request.url()).pathname === "/api/v1/documents";

/** What the card says at each moment of the reading, and how full its bar is. */
const SAYS = {
  waiting: { now: "Waiting for its turn", count: "Step 2 of 4", full: "25" },
  text: { now: "Reading the text", count: "Step 2 of 4", full: "25" },
  pages: { now: "Reading the pages", count: "Page 2 of 4", full: "31" },
  type: { now: "Finding out what it is", count: "Step 3 of 4", full: "50" },
  fields: { now: "Reading the fields", count: "Step 4 of 4", full: "75" },
} satisfies Record<(typeof WAITING_MOMENTS)[number], unknown>;

/** Notes, before each picture is drawn, whether Read is seen with its ring and how full which bar is. */
const noteTheWait = (page: Page) =>
  page.evaluateHandle(() => {
    const bars = new Set<Element>();
    const noted = { ring: false, bars, full: [] as number[] };
    new MutationObserver(() => {
      const read = document.querySelector('button[data-progress="working"]');
      if (read?.checkVisibility()) noted.ring = true;
      const bar = document.querySelector(
        '[role="progressbar"][aria-label^="Reading "]',
      );
      if (!bar) return;
      bars.add(bar);
      noted.full.push(Number(bar.getAttribute("aria-valuenow")));
    }).observe(document.body, {
      attributeFilter: ["aria-valuenow", "data-progress"],
      childList: true,
      subtree: true,
    });
    return noted;
  });

/** How far below the top of their card its bar and its button stand. */
const placesIn = (card: Locator) =>
  card.evaluate((box) => {
    const { top } = box.getBoundingClientRect();
    return [...box.querySelectorAll('[role="progressbar"], button')].map(
      (part) => Math.round(part.getBoundingClientRect().top - top),
    );
  });

/** The movement of the light in the step that is under way, or "none". */
const lightIn = (card: Locator) =>
  card.locator("[data-running]").evaluate((part) => {
    const { animationName, content } = getComputedStyle(part, "::before");
    return content === "none" ? "none" : animationName;
  });

for (const { name, size } of BOTH) {
  test.describe(`A purchase order on ${name}`, () => {
    test.use(size);

    test("one card with one bar follows it from the press until its fields are there", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signInAs(page, "SUPPORT", { fresh: true });
      await chooseOrder(page, { padding: SCAN });
      await slowUploads(page, SLOW);
      const tell = await tellTheReading(page);
      const noted = await noteTheWait(page);
      const card = cardOf(page);
      const title = card.getByRole("heading", { name: "customer order.pdf" });

      // Said before the file is there, so the server is never quicker.
      const stored = tell("waiting");
      await readOf(page).click();
      await expect(title).toBeFocused();
      await expect(readOf(page)).toBeHidden();
      await expect(card.getByText("Sending your file")).toBeVisible();
      await expect(card.getByText(/^\d+ K?B of \d+ KB$/)).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(card.getByRole("button", { name: "Cancel" })).toBeFocused();
      const places = await placesIn(card);
      expect(places).toHaveLength(2);
      await stored;
      // Cancel has gone, and what stands there now is not pressed by mistake.
      await expect(title).toBeFocused();

      for (const moment of WAITING_MOMENTS) {
        await tell(moment);
        const { now, count, full } = SAYS[moment];
        for (const words of [now, count]) {
          const line = card.getByText(words, { exact: true });
          await expect(line).toBeVisible();
          expect(await wordsAreCut(line), words).toBe(false);
        }
        await expect(barOf(page)).toHaveAttribute("aria-valuenow", full);
        expect(await placesIn(card), "nothing in the card moves").toEqual(
          places,
        );
        await expect(title).toBeFocused();
      }

      // The tests ask for less motion, so no light runs through the step.
      expect(await lightIn(card)).toBe("none");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      expect(await lightIn(card)).toBe("pb-run");
      await page.emulateMedia({ reducedMotion: "reduce" });

      await expect(card.getByText(/^You can leave this page/)).toBeVisible();
      expect(await placesIn(card)).toEqual(places);
      await expectNoAxeFaults(page, "main");

      await tell(null);
      await expect(
        page.getByRole("group", { name: "Fields found" }),
      ).toBeVisible({ timeout: 30_000 });
      await expect(barOf(page)).toHaveCount(0);
      await expect(card.getByText("Reading is finished")).toBeAttached();
      await expect(title).toBeFocused();

      const { ring, bars, full } = await noted.evaluate((all) => ({
        ...all,
        bars: all.bars.size,
      }));
      expect(ring, "the button shows that it was pressed").toBe(true);
      expect(bars, "the bar is never drawn anew").toBe(1);
      expect(full, "the bar never goes back").toEqual(
        [...full].sort((a, b) => a - b),
      );
      // What has left is told many times, and is never more than its step.
      const sending = new Set(full.filter((value) => value < 25));
      expect(sending.size).toBeGreaterThan(4);
    });

    test("one that is cancelled on its way is not stored, and waits in its form", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT", { fresh: true });
      await chooseOrder(page, { padding: SCAN });
      await slowUploads(page, VERY_SLOW);
      await readOf(page).click();
      // Seen to stop here: any file ends with its page, and this one is left below.
      const stopped = page.waitForEvent("requestfailed", isTheFile);
      await cardOf(page).getByRole("button", { name: "Cancel" }).click();
      await stopped;
      await expect(readOf(page)).toBeFocused();
      await expect(readOf(page)).toBeEnabled();
      await expect(cardOf(page)).toHaveCount(0);
      await expect(
        page.getByRole("list", { name: "Files to read" }),
      ).toContainText("customer order.pdf");
      expect(new URL(page.url()).search).toBe("");
      await page.goto("/documents");
      await expect(page.getByText("No documents yet")).toBeVisible();
    });
  });
}

for (const { name, size } of BOTH) {
  test.describe(`A file for an order on ${name}`, () => {
    test.use(size);

    test("shows in the dialog how much of it has left, until it is attached", async ({
      page,
    }) => {
      const { orderNo } = await storeNewDraft();
      await signInAs(page, "SUPPORT", { fresh: true });
      const dialog = await chooseAttachment(page, orderNo, { padding: SCAN });
      const letGo = await slowUploads(page, VERY_SLOW);
      const attach = dialog.getByRole("button", {
        name: "Attach",
        exact: true,
      });
      await attach.click();
      const bar = dialog.getByRole("progressbar", {
        name: "Attaching customer order.pdf",
      });
      await expect(bar).toBeVisible();
      await expect(bar).toHaveAttribute("aria-valuetext", /^\d+ KB of \d+ KB$/);
      // Half of the bar is the file, and half is its link to the order.
      const share = Number(await bar.getAttribute("aria-valuenow"));
      expect(share).toBeGreaterThan(0);
      expect(share).toBeLessThan(50);
      await expect(attach).toHaveAttribute("data-progress", "working");
      await expectNoAxeFaults(page, '[role="dialog"]');
      await expect(dialog).toBeVisible();
      await letGo();
      await expect(dialog).toBeHidden({ timeout: 30_000 });
      await expect(
        cornerOf(page).getByText(`File attached to ${orderNo}`),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "customer order.pdf" }),
      ).toBeVisible();
    });
  });
}

test.describe("A purchase order whose page is left while it is on its way", () => {
  test.use(LAPTOP);

  test("is stored, and the page that was opened keeps its address", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT", { fresh: true });
    await chooseOrder(page, { padding: SCAN });
    await slowUploads(page, SLOW);
    const answer = page.waitForResponse((each) => isTheFile(each.request()));
    await readOf(page).click();
    await expect(cardOf(page)).toBeVisible();
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: /^Orders/ })
      .click();
    const heading = page.getByRole("heading", { level: 1, name: "Orders" });
    await expect(heading).toBeVisible();
    expect((await answer).status()).toBe(202);
    await untilQuiet(page);
    await expect(heading).toBeVisible();
    expect(new URL(page.url()).searchParams.has("document")).toBe(false);
    await page.goto("/documents");
    // Once it is read the document goes by its number: its file's name stays the tooltip.
    await expect(
      page.getByTitle("customer order.pdf", { exact: true }),
    ).toBeVisible();
  });
});

/** Where the tools of a list stand, and how wide they are. */
const toolsOf = (page: Page) =>
  page
    .locator(":is(.lp-tools, .dt-tools) :is(button, input)")
    .evaluateAll((tools) =>
      tools
        .map((tool) => tool.getBoundingClientRect())
        .map(({ x, y, width }) => [x, y, width].map(Math.round).join(" ")),
    );

/** How many rows are in, once the first part of the items is, and how many there are. */
async function rowsSoFar(page: Page) {
  const count = cornerOf(page).getByText(/^200 of \d+ rows$/);
  await expect(count).toBeVisible();
  const total = Number(/\d+(?= rows)/.exec(await count.innerText())?.[0]);
  return { count, total };
}

/** The rows of the file that comes, without its head. */
async function rowsOf(download: Promise<Download>) {
  const text = await readFile(await (await download).path(), "utf8");
  return text.trim().split(/\r?\n/).length - 1;
}

for (const { name, size } of BOTH) {
  test.describe(`An export on ${name}`, () => {
    test.use(size);

    test("shows in the corner how many rows are in, then that the file is there", async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      const letGo = await openItemsAndHoldTheRest(page);
      const tools = await toolsOf(page);
      await exportAsCsv(page);
      const { count, total } = await rowsSoFar(page);
      const corner = cornerOf(page);
      const label = corner.getByText("Preparing the file", { exact: true });
      await expect(label).toBeVisible();
      expect(await wordsAreCut(label)).toBe(false);
      expect(await wordsAreCut(count)).toBe(false);
      await expect(
        corner.getByRole("progressbar", { name: "Preparing the file" }),
      ).toHaveAttribute(
        "aria-valuenow",
        String(Math.round((200 / total) * 100)),
      );
      expect(tools.length).toBeGreaterThan(2);
      expect(await toolsOf(page), "no tool of the list moves").toEqual(tools);
      await expectNoAxeFaults(page, '[data-slot="work-card"]');

      // A second one waits for the first.
      await page.getByRole("button", { name: "More", exact: true }).click();
      await expect(
        page.getByRole("menuitem", { name: "Export as CSV" }),
      ).toBeDisabled();
      await page.keyboard.press("Escape");

      const download = page.waitForEvent("download");
      letGo();
      expect(await rowsOf(download)).toBe(total);
      await expect(corner.getByText("The file was downloaded.")).toBeVisible();
      await expect(label).toHaveCount(0);
    });
  });
}

test.describe("An export whose list is left", () => {
  test.use(LAPTOP);

  test("goes on, and says so on the page that was opened", async ({ page }) => {
    await signInAs(page, "SUPPORT");
    const letGo = await openItemsAndHoldTheRest(page);
    await exportAsCsv(page);
    const { count, total } = await rowsSoFar(page);
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: /^Orders/ })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Orders" }),
    ).toBeVisible();
    await expect(count).toBeVisible();
    const download = page.waitForEvent("download");
    letGo();
    expect(await rowsOf(download)).toBe(total);
    await expect(
      cornerOf(page).getByText("The file was downloaded."),
    ).toBeVisible();
  });
});
