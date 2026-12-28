// Spark's panel (#728), third round: the checks that were blind, broken again, and the ones added since.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const S = W + "features/directions/spark/";
const BREAKS = {
  "broken-c": [
    [
      "a press leaves the hint",
      W + "components/common/useHoverTip.ts",
      `    if (aroundAButton) el.addEventListener("pointerdown", close);\n`,
      ``,
    ],
    [
      "the language has a fixed width",
      S + "voice/DictationLanguagePicker.tsx",
      `  "w-auto border-transparent`,
      `  "w-24 border-transparent`,
    ],
    [
      "the field of Rows per page is too narrow",
      W + "components/common/data-table/Pagination.tsx",
      `            className="w-auto"`,
      `            className="w-12"`,
    ],
  ],
  "broken-d": [
    [
      "the language keeps the width of its longest name",
      S + "voice/DictationLanguagePicker.tsx",
      `      fitsChoice\n`,
      ``,
    ],
  ],
  "broken-e": [
    [
      "the text shares the line of the buttons",
      W + "components/kit/PromptBar.tsx",
      `beforeSend ? "flex-wrap justify-end" : null`,
      `beforeSend ? null : "flex-wrap justify-end"`,
    ],
    [
      "the text has no line of its own",
      W + "components/kit/PromptBar.tsx",
      `beforeSend ? "w-full" : "flex-1"`,
      `beforeSend ? "flex-1" : "w-full"`,
    ],
  ],
};
const variant = process.argv[2];
for (const [name, breaks] of Object.entries(BREAKS)) {
  if (variant !== "try" && variant !== name) continue;
  for (const [what, file, from, to] of breaks) {
    const text = readFileSync(file, "utf8").split("\r\n").join("\n");
    const n = text.split(from).length - 1;
    if (variant === "try") {
      console.log(n === 1 ? "ok  " : `${n} MATCHES`, name, what);
      continue;
    }
    if (n !== 1) throw new Error(`${name} ${what}: ${n} matches`);
    writeFileSync(file, text.split(from).join(to));
  }
  if (variant === name) console.log("changed on purpose:", name);
}
