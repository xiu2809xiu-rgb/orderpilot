// Deliberate faults of the two side panels and the head of the Orders list (#726) that only a browser can see.
// Each variant holds several, in places that different tests look at.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const O = W + "features/directions/screens/orders/";
const FRAME = W + "components/common/SideSheet.css";
const PEEK = O + "peek/peek.css";
const CSS = O + "orders.css";
const SPEC = "apps/e2e/tests/orders-panels.spec.ts";
const BREAKS = {
  c1: [
    [
      "ring of the views",
      W + "components/ui/tabs.tsx",
      "onMouseDown={focusByPress}",
      "",
    ],
    [
      "ring of the steps",
      O + "peek/StepLine.tsx",
      "onMouseDown={focusByPress}",
      "",
    ],
    [
      "strip",
      CSS,
      "  min-width: 0;\n  max-width: 100%;\n}\n\n/* The bulk-action bar",
      "}\n\n/* The bulk-action bar",
    ],
    [
      "count",
      O + "filters/FiltersPanel.tsx",
      "  const count = w.filtered.length;\n",
      "  const count = w.pageRows.length;\n",
    ],
    [
      "one kind",
      O + "filters/CustomerFilter.tsx",
      "            CONTROL_SKIN,\n",
      "",
    ],
    [
      "wheel",
      W + "components/ui/command.tsx",
      "overflow-y-auto",
      "overflow-hidden",
    ],
    [
      "contrast",
      O + "peek/PeekFacts.tsx",
      "fs-12 text-muted-foreground",
      "fs-12 text-border",
    ],
    [
      "scroll",
      PEEK,
      "  flex-direction: column;\n  gap: 2.5rem;\n",
      "  flex-direction: column;\n  gap: 22rem;\n",
    ],
  ],
  c2: [
    ["detail, laptop", PEEK, "  min-height: 4.25rem;\n", "  min-height: 0;\n"],
    [
      "detail, phone",
      PEEK,
      "    min-height: 5.5rem;\n",
      "    min-height: 0;\n",
    ],
    [
      "picture",
      O + "filters/FiltersPanel.tsx",
      `active > 0 ? "max-md:hidden" : undefined`,
      "undefined",
    ],
    [
      "right edge",
      O + "filters/FiltersPanel.tsx",
      `"-mr-4 ml-auto"`,
      `"ml-auto"`,
    ],
    [
      "contrast in the filters",
      O + "filters/FilterField.tsx",
      "fs-14 block w-fit font-medium",
      "fs-14 block w-fit font-medium text-border",
    ],
    [
      "corners",
      FRAME,
      "  border-radius: var(--radius-card);\n",
      "  border-radius: 0;\n",
    ],
    [
      "reduced",
      W + "styles/index.css",
      "      animation-duration: 0.01ms !important;\n",
      "",
    ],
  ],
  c3: [
    [
      "left edge",
      W + "components/common/data-table/ColumnChoices.tsx",
      `"-ml-3 pointer-coarse:h-11"`,
      `"pointer-coarse:h-11"`,
    ],
    [
      "hint",
      W + "locales/en/directions-orders.json",
      `"searchHint": "Order, PO, customer"`,
      `"searchHint": "Order, PO or customer"`,
    ],
    [
      "phone's strip",
      CSS,
      "  .od-view {\n    gap: 0.25rem;\n    padding-inline: 0.5rem;\n  }\n",
      "",
    ],
    ["gap", FRAME, "  right: var(--dx-panel-edge);\n", "  right: 0;\n"],
    [
      "way in",
      FRAME,
      "@keyframes side-sheet-in {",
      "@keyframes side-sheet-inn {",
    ],
    [
      "height of a step",
      PEEK,
      "  height: 2.75rem;\n  min-width: 0;\n",
      "  height: 1.5rem;\n  min-width: 0;\n",
    ],
    [
      "label",
      O + "filters/FilterField.tsx",
      "htmlFor={htmlFor}",
      "htmlFor={`${htmlFor}-gone`}",
    ],
  ],
  // No fault: it prints what axe leaves open.
  axe: [
    [
      "look",
      SPEC,
      "  const { violations } = await new AxeBuilder({ page })\n",
      "  const { violations, incomplete } = await new AxeBuilder({ page })\n",
    ],
    [
      "print",
      SPEC,
      "  expect(\n    violations.map(\n",
      `  for (const { id, nodes } of incomplete)
    for (const node of nodes)
      console.log(
        "OPEN",
        id,
        [...node.any, ...node.all, ...node.none]
          .map(({ message }) => message)
          .join(" / ")
          .slice(0, 200),
        "AT",
        node.target.join(" ").slice(0, 160),
        "HTML",
        node.html.replace(/\\s+/g, " ").slice(0, 160),
      );
  expect(
    violations.map(
`,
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
