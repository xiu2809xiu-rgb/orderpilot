// Prints synthetic-po-chromium.html to synthetic-po-chromium.pdf with the
// repository's own Playwright and its Chromium, so the PDF is made by a
// browser's print engine and not by the generator of the demo documents.
//
//   node apps/api/test/fixtures/documents/print-synthetic-po.mjs
//
// Chromium is the one Playwright installs (`pnpm --filter @orderpilot/e2e exec
// playwright install chromium`). Synthetic demo data only.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const requireE2e = createRequire(here("../../../../e2e/package.json"));
const { chromium } = requireE2e("@playwright/test");

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(new URL("synthetic-po-chromium.html", import.meta.url).href);
  await page.pdf({
    path: here("synthetic-po-chromium.pdf"),
    format: "A4",
    printBackground: false,
    preferCSSPageSize: true,
  });
} finally {
  await browser.close();
}
