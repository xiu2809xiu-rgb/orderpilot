// Prints the three pages beside it (a PI, a sales invoice and a packing list,
// each written as HTML) to PDF with the repository's own Playwright, so that
// each PDF is made by a browser's print engine and not by the generator of the
// demo documents.
//
//   node apps/api/test/fixtures/documents/print-synthetic-documents.mjs
//   node apps/api/test/fixtures/documents/print-synthetic-documents.mjs --executable <chromium>
//
// Without `--executable` it uses the Chromium that Playwright installs
// (`pnpm --filter @orderpilot/e2e exec playwright install chromium`). With it,
// any Chromium or headless shell of a nearby build prints the same pages. The
// PO's page has its own script, print-synthetic-po.mjs. Synthetic demo data only.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const STEMS = [
  "synthetic-pi-chromium",
  "synthetic-invoice-chromium",
  "synthetic-pl-chromium",
];

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const requireE2e = createRequire(here("../../../../e2e/package.json"));
const { chromium } = requireE2e("@playwright/test");

const flag = process.argv.indexOf("--executable");
const executablePath = flag === -1 ? undefined : process.argv[flag + 1];
if (
  flag !== -1 &&
  (executablePath === undefined || executablePath.startsWith("--"))
) {
  throw new Error(
    "--executable needs the path of a Chromium or headless shell.",
  );
}

const browser = await chromium.launch(
  executablePath === undefined ? {} : { executablePath },
);
try {
  for (const stem of STEMS) {
    const page = await browser.newPage();
    await page.goto(new URL(`${stem}.html`, import.meta.url).href);
    await page.pdf({
      path: here(`${stem}.pdf`),
      format: "A4",
      printBackground: false,
      preferCSSPageSize: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
