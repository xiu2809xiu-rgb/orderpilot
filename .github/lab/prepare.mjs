// Hold to confirm (#729, ADR 0124), broken on purpose: does hold-to-confirm.spec.ts notice?
// The two that the second round did not show: see lab/holds2.
import { readFileSync, writeFileSync } from "node:fs";
const S = "apps/web/src/components/common/";
export const BREAKS = {
  "broken-h": [
    [
      "the second click of a double-click is a second press",
      `${S}useHold.ts`,
      `export const ONE_PRESS_MS = 500;`,
      `export const ONE_PRESS_MS = 1;`,
    ],
    [
      "a contrast theme has no bar of its own",
      `${S}hold-button.css`,
      `@media (forced-colors: active) {\n  .hold-fill {\n    top: auto;\n    height: 4px;\n    background: Highlight;\n  }\n}\n`,
      ``,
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
