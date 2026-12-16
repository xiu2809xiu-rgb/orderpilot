// Prints the PDFs that the reader tests use for right-to-left and CJK text.
// Chromium is the producer on purpose: it draws such lines glyph by glyph in
// an order that differs from the text pdf.js reports, which a hand-written PDF
// would not show. Fonts are Noto (SIL Open Font License), read from a folder
// outside the repository, and only the subsets that Chromium embeds are kept.
//
// Usage: node print-reader-fixtures.mjs <fonts-dir> [out-dir]
// The fonts dir holds heb.ttf, ara.ttf, cjk.otf and lat.ttf (Noto Sans Hebrew,
// Arabic, SC and Latin). The text is synthetic order wording and numbers.
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fontsDir = resolve(process.argv[2] ?? "");
const outDir = resolve(
  process.argv[3] ?? resolve(here, "../../api/test/fixtures/reader"),
);

const face = (family, file) =>
  `@font-face{font-family:"${family}";src:url("${pathToFileURL(resolve(fontsDir, file)).href}")}`;

const page = (
  lines,
) => `<!doctype html><html><head><meta charset="utf-8"><style>
${face("NHeb", "heb.ttf")}${face("NAra", "ara.ttf")}${face("NCjk", "cjk.otf")}${face("NLat", "lat.ttf")}
body{font:16px NLat;margin:40px;-webkit-print-color-adjust:exact}
p{margin:0 0 24px}
.heb{font-family:NHeb,NLat}.ara{font-family:NAra,NLat}.cjk{font-family:NCjk,NLat}
.white{color:#fff}
</style></head><body>${lines}</body></html>`;

const control = `<p>Quantity 10 units</p>`;
const files = {
  "hebrew.pdf": page(`${control}<p class="heb" dir="rtl">כמות 10 יחידות</p>`),
  "arabic.pdf": page(
    `${control}<p class="ara" dir="rtl">الكمية 10 وحدات</p><p class="ara" dir="rtl">رقم الطلب</p>`,
  ),
  "cjk.pdf": page(
    `${control}<p class="cjk">数量 10 件</p><p class="cjk">ＰＯ１２３&#x3000;数量１０</p><p class="cjk">ｶﾞｷﾞ ガギ</p>`,
  ),
  // An honest Hebrew word, then a different one in white on the white page. The content is
  // reproducible, the bytes are not: Chromium stamps dates and ids into each PDF.
  "hebrew-white.pdf": page(
    `${control}<p class="heb" dir="rtl">כמות</p><p class="heb white" dir="rtl">אלף בית</p>`,
  ),
};

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [name, html] of Object.entries(files)) {
    const tab = await browser.newPage();
    await tab.setContent(html);
    await tab.evaluate("document.fonts.ready");
    const bytes = await tab.pdf({
      width: "6in",
      height: "3in",
      printBackground: true,
    });
    writeFileSync(resolve(outDir, name), bytes);
    console.log(name, bytes.length);
    await tab.close();
  }
} finally {
  await browser.close();
}
