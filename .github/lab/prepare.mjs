// Deliberate faults of the head of the Orders list (#726) that only a browser can see, each alone.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const O = W + "features/directions/screens/orders/";
const BREAKS = {
  picture: [
    [
      "the picture stays beside the count",
      O + "filters/FiltersPanel.tsx",
      `active > 0 ? "max-md:hidden" : undefined`,
      "undefined",
    ],
  ],
  hint: [
    [
      "a hint too long for a phone",
      W + "locales/en/directions-orders.json",
      `"searchHint": "Order, PO, customer"`,
      `"searchHint": "Order, PO or customer"`,
    ],
  ],
  left: [
    [
      "one left edge in the columns",
      W + "components/common/data-table/ColumnChoices.tsx",
      `"-ml-3 pointer-coarse:h-11"`,
      `"pointer-coarse:h-11"`,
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
