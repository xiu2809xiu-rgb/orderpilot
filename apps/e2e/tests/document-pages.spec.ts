import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import {
  checkPage,
  expect,
  expectPageAt,
  expectRefused,
  signInAs,
  test,
} from "../src/index.js";

// P-18, steps 3 and 5 (#490, #503): a Support user's own PDF is drawn on the
// Upload page, a page at a time. Once its fields are read, a box lies over each
// field found, and the faint outlines of plain text are left out; the checks
// below hold that every box (or outline, where there is none) lies over ink,
// on the whole page and on one made twice as large (P-93, #231).
// The two-page demo PO is sent under another file name, so the page's two
// scripted samples do not take it. The bytes get a comment after the end
// marker, which a PDF reader ignores, so each run sends a file the server has
// not seen (the same file from one sign-in would come back as "Already
// stored"). The whole test runs at device pixel ratio 1, and again at 2:
// each run sends one file, so with the upload spec the three of them stay
// under the limit of 10 uploads an hour for one sign-in.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-boxed-so-0102.pdf",
);

/** The box a page is drawn in, once it is drawn. */
const drawnBox = (page: Page): Locator =>
  page.locator('[data-slot="page-sheet"][data-drawn="true"]');

/** The layer of boxes over the page, once the fields are read and the page is drawn. */
const fieldBoxes = (page: Page): Locator =>
  page.getByRole("group", { name: "Fields on this page" });

interface Measured {
  readonly canvasPx: { width: number; height: number };
  readonly cssBox: { width: number; height: number };
  readonly ratio: number;
  /** Share of the canvas's pixels that are not white. */
  readonly inkShare: number;
  /** The outline layer's size, and where its corner lies from the canvas's corner, in CSS pixels. */
  readonly outlineBox: {
    width: number;
    height: number;
    left: number;
    top: number;
  };
  /** Marks over the page, and how many of them lie over no ink: the field boxes, or the outlines without data-hidden. */
  readonly plain: number;
  readonly bare: { index: number; box: number[] }[];
}

/** Reads the drawn canvas in the page itself: its size, its ink, and what lies under each outline. */
async function measure(page: Page): Promise<Measured> {
  return page.evaluate(() => {
    // The page's own canvas: the shell draws on canvases of its own (WebGL among them).
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-slot="page-sheet"] canvas',
    );
    const layer = document.querySelector(
      '[data-slot="page-sheet"] [data-slot="page-outlines"]',
    );
    if (!canvas || !layer) throw new Error("no drawn page");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2d context");
    const rect = canvas.getBoundingClientRect();
    const layerRect = layer.getBoundingClientRect();
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    let ink = 0;
    for (let at = 0; at < pixels.data.length; at += 4) {
      const [r, g, b] = [
        pixels.data[at] ?? 255,
        pixels.data[at + 1] ?? 255,
        pixels.data[at + 2] ?? 255,
      ];
      if (r < 255 || g < 255 || b < 255) ink += 1;
    }
    const scale = canvas.width / rect.width;
    // Under the field boxes the plain outlines are not drawn (ADR 0079), so the boxes are the marks.
    const sheet = layer.closest('[data-slot="page-sheet"]');
    const plain = [
      ...(sheet?.querySelectorAll(
        '.dx-pdf-outline:not([data-hidden]), [data-slot="field-boxes"] .dx-box',
      ) ?? []),
    ];
    const bare: { index: number; box: number[] }[] = [];
    plain.forEach((outline, index) => {
      const box = outline.getBoundingClientRect();
      // Inside the box, inset by 1 CSS px: ink, not the edge. CI's Chromium
      // draws text 1 to 2 px wider, so only the presence of ink is asked.
      const left = Math.max(0, Math.floor((box.left - rect.left + 1) * scale));
      const top = Math.max(0, Math.floor((box.top - rect.top + 1) * scale));
      const width = Math.floor((box.width - 2) * scale);
      const height = Math.floor((box.height - 2) * scale);
      let found = false;
      if (width > 0 && height > 0) {
        const area = context.getImageData(left, top, width, height).data;
        for (let at = 0; at < area.length && !found; at += 4) {
          found =
            (area[at] ?? 255) <= 230 ||
            (area[at + 1] ?? 255) <= 230 ||
            (area[at + 2] ?? 255) <= 230;
        }
      }
      if (!found) bare.push({ index, box: [left, top, width, height] });
    });
    return {
      canvasPx: { width: canvas.width, height: canvas.height },
      cssBox: { width: rect.width, height: rect.height },
      ratio: window.devicePixelRatio,
      inkShare: ink / (canvas.width * canvas.height),
      outlineBox: {
        width: layerRect.width,
        height: layerRect.height,
        left: layerRect.left - rect.left,
        top: layerRect.top - rect.top,
      },
      plain: plain.length,
      bare,
    };
  });
}

function expectDrawnWell(measured: Measured, label: string) {
  expect(
    measured.inkShare,
    `${label}: the canvas is not blank`,
  ).toBeGreaterThan(0.01);
  // The canvas buffer is the box on screen times the ratio, to the pixel.
  expect(
    Math.abs(
      measured.canvasPx.width -
        Math.floor(measured.cssBox.width * measured.ratio),
    ),
    `${label}: canvas width`,
  ).toBeLessThanOrEqual(1);
  // The height too: a stretched buffer would still have the right width.
  expect(
    Math.abs(
      measured.canvasPx.height -
        Math.floor(measured.cssBox.height * measured.ratio),
    ),
    `${label}: canvas height`,
  ).toBeLessThanOrEqual(1);
  // The outline layer covers the same box as the canvas: the same size, from the same corner.
  expect(
    Math.abs(measured.outlineBox.width - measured.cssBox.width),
    `${label}: outline layer width`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(measured.outlineBox.height - measured.cssBox.height),
    `${label}: outline layer height`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(measured.outlineBox.left),
    `${label}: outline layer left`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(measured.outlineBox.top),
    `${label}: outline layer top`,
  ).toBeLessThanOrEqual(1);
  expect(measured.plain, `${label}: there are marks`).toBeGreaterThan(0);
  expect(measured.bare, `${label}: every mark lies over printed text`).toEqual(
    [],
  );
}

async function drawsOwnPdf(page: Page) {
  const workers: string[] = [];
  const workerErrors: string[] = [];
  const workerTypes: string[] = [];
  page.on("worker", (worker) => {
    workers.push(worker.url());
    worker.on("console", (message) => {
      if (message.type() === "error") workerErrors.push(message.text());
    });
  });
  page.on("response", (response) => {
    if (/\/assets\/pdf\.worker[^/]*$/.test(new URL(response.url()).pathname)) {
      workerTypes.push(response.headers()["content-type"] ?? "");
    }
  });
  const fileResponses: { status: number; headers: Record<string, string> }[] =
    [];
  page.on("response", (response) => {
    if (/\/documents\/[0-9a-f-]{36}\/file$/.test(response.url())) {
      fileResponses.push({
        status: response.status(),
        headers: response.headers(),
      });
    }
  });

  const original = await readFile(DEMO_PDF);
  const buffer = Buffer.concat([
    original,
    Buffer.from(`\n% end-to-end run ${randomUUID()}\n`),
  ]);
  await signInAs(page, "SUPPORT");
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "customer order \u2013 pages.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await page.getByRole("button", { name: "Read with Spark" }).click();
  await expect(page.getByText(/^Found \d+ fields\./)).toBeVisible({
    timeout: 30_000,
  });
  await expect(drawnBox(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Page 1 of 2")).toBeVisible();
  // The fields are read after the text: the boxes come with them.
  await expect(fieldBoxes(page)).toBeVisible({ timeout: 30_000 });

  // A real worker, served as a script by the site: pdf.js's fallback, which
  // runs on the page and starts no worker, would not show here.
  expect(
    workers.some((url) => /\/assets\/pdf\.worker[^/]*\.js$/.test(url)),
  ).toBe(true);
  expect(workerTypes.length).toBeGreaterThan(0);
  for (const type of workerTypes) expect(type).toContain("javascript");
  expect(workerErrors).toEqual([]);

  // The file route's answer, as the browser got it through the site's server.
  expect(fileResponses.length).toBeGreaterThan(0);
  const [file] = fileResponses;
  expect(file?.status).toBe(200);
  expect(file?.headers["content-type"]).toBe("application/pdf");
  expect(file?.headers["cache-control"]).toBe("private, no-store");
  expect(file?.headers["content-disposition"]).toBe(
    'attachment; filename="document.pdf"',
  );
  expect(file?.headers["content-security-policy"]).toContain("sandbox");
  expect(file?.headers.etag).toBeUndefined();

  expectDrawnWell(await measure(page), "page 1");

  // Larger, it is drawn again and not stretched, and the marks grow with it.
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  await zoomIn.click();
  await zoomIn.click();
  await expectPageAt(page, 2);
  expectDrawnWell(await measure(page), "page 1 at 200 %");
  await page.getByRole("button", { name: "Zoom 200%, back to 100%" }).click();
  await expectPageAt(page, 1);

  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(drawnBox(page)).toBeVisible();
  await expect(fieldBoxes(page)).toBeVisible();
  expectDrawnWell(await measure(page), "page 2");

  // Axe in a real browser, and no sideways scroll at 390 px: the widths also
  // make the page view draw again at each new size.
  await checkPage(page);
  await expect(drawnBox(page)).toBeVisible();
}

test.describe("at a device pixel ratio of 1", () => {
  test.use({ deviceScaleFactor: 1 });

  test("Support's own PDF is drawn page by page, with its outlines over printed text", async ({
    page,
  }) => {
    await drawsOwnPdf(page);
  });
});

test.describe("at a device pixel ratio of 2", () => {
  test.use({ deviceScaleFactor: 2 });

  test("Support's own PDF is drawn sharp on a dense screen, with its outlines over printed text", async ({
    page,
  }) => {
    await drawsOwnPdf(page);
  });
});

test.describe("a role that may not see prices", () => {
  for (const role of ["WAREHOUSE", "LOGISTICS"] as const) {
    test(`${role} is refused the file of any id, even one that does not exist`, async () => {
      await expectRefused(role, "GET", `/documents/${randomUUID()}/file`);
    });
  }
});
