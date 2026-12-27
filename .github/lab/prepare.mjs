// Deliberate faults of the two side panels and the head of the Orders list (#726) that only a browser can see.
// Each variant holds several, in places that different tests look at.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const O = W + "features/directions/screens/orders/";
const FRAME = W + "components/common/SideSheet.css";
const PEEK = O + "peek/peek.css";
const BREAKS = {
  b1: [
    ["gap", FRAME, "  right: var(--dx-panel-edge);\n", "  right: 0;\n"],
    ["detail", PEEK, "    min-height: 5.5rem;\n", "    min-height: 0;\n"],
    [
      "wheel",
      O + "filters/CustomerFilter.tsx",
      "<Popover modal open={open}",
      "<Popover open={open}",
    ],
  ],
  b2: [
    [
      "corners",
      FRAME,
      "  border-radius: var(--radius-card);\n",
      "  border-radius: 0;\n",
    ],
    [
      "height",
      PEEK,
      "  height: 2.75rem;\n  min-width: 0;\n",
      "  height: 1.5rem;\n  min-width: 0;\n",
    ],
    [
      "reduced",
      W + "styles/index.css",
      "      animation-duration: 0.01ms !important;\n",
      "",
    ],
    [
      "hint",
      W + "locales/en/directions-orders.json",
      `"searchHint": "Order, PO or customer"`,
      `"searchHint": "Order number, PO number or the name of the customer"`,
    ],
  ],
  b3: [
    [
      "scroll",
      PEEK,
      "  flex-direction: column;\n  gap: 2.5rem;\n",
      "  flex-direction: column;\n  gap: 14rem;\n",
    ],
    [
      "line",
      PEEK,
      ".pk-line {\n  display: flex;\n",
      ".pk-line {\n  display: flex;\n  flex-wrap: wrap;\n",
    ],
    [
      "line",
      PEEK,
      "  height: 2.75rem;\n  min-width: 0;\n",
      "  height: 2.75rem;\n  min-width: 2.75rem;\n",
    ],
    [
      "count",
      O + "filters/FiltersPanel.tsx",
      "  const count = w.filtered.length;\n",
      "  const count = w.pageRows.length;\n",
    ],
    [
      "way in",
      FRAME,
      "@keyframes side-sheet-in {",
      "@keyframes side-sheet-inn {",
    ],
    [
      "row",
      O + "orders.css",
      ".od-toolbar {\n  display: flex;\n",
      ".od-toolbar {\n  display: grid;\n",
    ],
  ],
  b4: [
    [
      "contrast",
      O + "peek/PeekFacts.tsx",
      "fs-12 text-muted-foreground",
      "fs-12 text-border",
    ],
    [
      "large",
      PEEK,
      "  font-size: var(--type-28);\n",
      "  font-size: var(--type-20);\n",
    ],
    [
      "tabs",
      O + "orders.css",
      "  height: 2.5rem;\n  align-items: center;\n  gap: 0.5rem;\n  padding-inline: 0.75rem;\n",
      "  height: 2.5rem;\n  align-items: center;\n  gap: 0.5rem;\n  padding-inline: 1.5rem;\n",
    ],
  ],
  b5: [
    [
      "label",
      O + "filters/FilterField.tsx",
      "htmlFor={htmlFor}",
      "htmlFor={`${htmlFor}-gone`}",
    ],
    ["dimmed", W + "components/ui/sheet.tsx", "bg-black/50", "bg-black/0"],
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
