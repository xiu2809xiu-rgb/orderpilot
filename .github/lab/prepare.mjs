// The deliberate faults of the record pages (#727) that the second run left open. Each variant
// holds faults that different tests should notice, so that one build shows several.
import { readFileSync, writeFileSync } from "node:fs";
const M = "apps/web/src/features/master-data/";
const BREAKS = {
  broken1: [
    [
      "what wraps under a name on a phone touches it",
      "apps/web/src/components/common/data-table/DataTableRow.tsx",
      `items-center gap-x-2 gap-y-1 text-xs`,
      `items-center gap-x-2 text-xs`,
    ],
    [
      "a phone gets the unit cost of a purchase order too",
      M + "itemSupplyColumns.tsx",
      `      kind: "money",\n      phone: "hidden",`,
      `      kind: "money",`,
    ],
  ],
  broken2: [
    [
      "the column heads are too pale",
      M + "record.css",
      `.rec-table th {\n  height: 2.25rem;\n  background: var(--dx-card-work-bg);\n  color: var(--muted-foreground);`,
      `.rec-table th {\n  height: 2.25rem;\n  background: var(--dx-card-work-bg);\n  color: rgb(128 140 150 / 0.7);`,
    ],
    [
      "the last words of a page, out of sight, are too pale",
      M + "record.css",
      ".rec-fact dt {\n  font-size: var(--type-12);\n  line-height: 1rem;\n  color: var(--muted-foreground);",
      ".rec-fact dt {\n  font-size: var(--type-12);\n  line-height: 1rem;\n  color: rgb(128 140 150 / 0.7);",
    ],
    [
      "a mark in a phone's row touches the row's line",
      M + "record.css",
      ".rec-table[data-stacked] td {\n  padding-block: 0.625rem;",
      ".rec-table[data-stacked] td {\n  padding-block: 0;",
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
