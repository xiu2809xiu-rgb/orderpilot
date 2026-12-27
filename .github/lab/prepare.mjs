// Deliberate faults of the two side panels and the head of the Orders list (#726) that the last run did not notice, or could not show.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const O = W + "features/directions/screens/orders/";
const PEEK = O + "peek/peek.css";
const CSS = O + "orders.css";
const SPEC = "apps/e2e/tests/orders-panels.spec.ts";
const OVER = `const OVER_THE_WORDS = ".sr-edges, .click-pulse-layer";`;
const BREAKS = {
  d1: [
    [
      "count",
      O + "filters/FiltersPanel.tsx",
      "  const count = w.filtered.length;\n",
      "  const count = w.pageRows.length;\n",
    ],
    [
      "contrast in the facts",
      O + "peek/PeekFacts.tsx",
      "fs-12 text-muted-foreground",
      "fs-12 text-border",
    ],
    [
      "phone's strip",
      CSS,
      "  .od-top .od-view {\n    gap: 0.25rem;\n    padding-inline: 0.5rem;\n  }\n",
      "  .od-view {\n    gap: 0.25rem;\n    padding-inline: 0.5rem;\n  }\n",
    ],
    [
      "third column",
      CSS,
      "  .od-toolbar {\n    grid-template-columns: minmax(0, 1fr) auto;\n  }\n\n",
      "",
    ],
    [
      "detail, phone",
      PEEK,
      "    min-height: 4.25rem;\n",
      "    min-height: 0;\n",
    ],
  ],
  d2: [
    [
      "contrast in the filters",
      O + "filters/FilterField.tsx",
      "fs-14 block w-fit font-medium",
      "fs-14 block w-fit font-medium text-border",
    ],
  ],
  // The test itself, half blind again.
  d3: [
    [
      "the press ring's layer stays",
      SPEC,
      OVER,
      `const OVER_THE_WORDS = ".sr-edges";`,
    ],
  ],
  d4: [
    [
      "the edges stay",
      SPEC,
      OVER,
      `const OVER_THE_WORDS = ".click-pulse-layer";`,
    ],
  ],
};
const variant = process.argv[2];
for (const [name, breaks] of Object.entries(BREAKS)) {
  if (variant !== "try" && variant !== name) continue;
  for (const [what, file, from, to] of breaks) {
    const text = readFileSync(file, "utf8");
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
