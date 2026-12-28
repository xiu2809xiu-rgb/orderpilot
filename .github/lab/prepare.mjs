// The gliding highlight (#729), first round: what the browser test must notice.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const G = W + "components/ui/glide.ts";
const C = W + "components/ui/glide.css";
const BREAKS = {
  "broken-a": [
    [
      "it runs from the picked entry to the last one",
      G,
      `[{ ...first, offset: 0 }]`,
      `[{ ...first }]`,
    ],
  ],
  // Four faults, each for a test of its own.
  "broken-b": [
    [
      "a row of the side menu cuts it off",
      W + "app/shell/shell.css",
      `.dx-groups > section > ul > li {\n  display: flex;\n`,
      `.dx-groups > section > ul > li {\n  display: flex;\n  overflow: hidden;\n`,
    ],
    [
      "the tabs are not watched",
      W + "components/ui/tabs.tsx",
      `      ref={strip}\n`,
      `      ref={ref}\n`,
    ],
    [
      "less motion is not asked for",
      G,
      `    if (prefersReducedMotion()) return;\n`,
      ``,
    ],
    [
      "a second pick sets off from the entry",
      G,
      `      way?.to === left ? placeNow(way) : left.getBoundingClientRect();`,
      `      left.getBoundingClientRect();`,
    ],
  ],
  "broken-c": [
    [
      "the picked entry has its own ground as well",
      C,
      `  --dx-current-bg: transparent;\n`,
      ``,
    ],
  ],
  "broken-d": [
    ["the ground of the last entry fades", G, `    atOnce(left);\n`, ``],
  ],
  "broken-e": [
    ["it lies behind the strip's own ground", C, `  isolation: isolate;\n`, ``],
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
