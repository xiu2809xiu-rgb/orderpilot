// The last deliberate faults of the Orders panels (#726), each alone.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const O = W + "features/directions/screens/orders/";
const BREAKS = {
  leaving: [
    [
      "a pill that is fading is taken for the next one",
      W + "components/common/pillFocus.ts",
      `item instanceof HTMLElement && !item.hasAttribute("data-leaving")`,
      "item instanceof HTMLElement",
    ],
  ],
  reduced: [
    [
      "the way in is drawn under less movement",
      W + "components/common/SideSheet.css",
      "  .side-sheet[data-state] {\n    animation: none;\n  }\n",
      "",
    ],
  ],
  always: [
    [
      "the picture is gone on a phone with no filter on",
      O + "filters/FiltersPanel.tsx",
      `active > 0 ? "max-md:hidden" : undefined`,
      `active >= 0 ? "max-md:hidden" : undefined`,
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
