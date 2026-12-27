// Deliberate faults of the record pages (#727) for the browser spec. Each variant holds
// faults that different tests should notice, so that one build shows several.
import { readFileSync, writeFileSync } from "node:fs";
const M = "apps/web/src/features/master-data/";
const BREAKS = {
  broken1: [
    [
      "the vendors are not sorted late first",
      M + "VendorsPage.tsx",
      `  columnId: "overduePurchaseOrders",\n  direction: "desc",`,
      `  columnId: "no",\n  direction: "asc",`,
    ],
    [
      "only the words of a fold's line can be pressed",
      M + "record.css",
      `.rec-folds > details > summary {\n  width: auto;`,
      `.rec-folds > details > summary {\n  width: fit-content;`,
    ],
    [
      "the column heads are too pale",
      M + "record.css",
      `.rec-table th {\n  height: 2.25rem;\n  background: var(--dx-card-work-bg);\n  color: var(--muted-foreground);`,
      `.rec-table th {\n  height: 2.25rem;\n  background: var(--dx-card-work-bg);\n  color: rgb(128 140 150 / 0.7);`,
    ],
    [
      "rows with a mark touch their line",
      M + "record.css",
      `.rec-table td {\n  height: 2.5rem;\n  padding-block: 0.375rem;`,
      `.rec-table td {\n  height: 2.5rem;\n  padding-block: 0;`,
    ],
    [
      "what wraps under a name on a phone touches it",
      "apps/web/src/components/common/data-table/DataTableRow.tsx",
      `items-center gap-x-2 gap-y-1 text-xs`,
      `items-center gap-x-2 text-xs`,
    ],
    [
      "a customer's order shares its draft with every new order",
      "apps/web/src/features/orders/orderDocumentParts.ts",
      `return customerNo === null ? "order.new" : \`order.new.\${customerNo}\`;`,
      `return customerNo === "" ? "" : "order.new";`,
    ],
  ],
  broken2: [
    [
      "the first column stands off the title's edge",
      M + "record.css",
      `.rec-list .rec-table :is(th, td):first-child {\n  padding-left: var(--dx-card-pad);\n}`,
      `.rec-list .rec-table :is(th, td):first-child {\n  padding-left: 1.125rem;\n}`,
    ],
    [
      "the other figure is as large as the sentence",
      M + "record.css",
      `.rec-side-value {\n  margin-top: 0.25rem;\n  font-size: var(--type-18);`,
      `.rec-side-value {\n  margin-top: 0.25rem;\n  font-size: var(--type-28);`,
    ],
    [
      "a phone gets the unit cost of a purchase order too",
      M + "itemSupplyColumns.tsx",
      `      kind: "money",\n      phone: "hidden",`,
      `      kind: "money",`,
    ],
    [
      "the server shows the value of an order to every role",
      "apps/api/src/modules/master-data/master-data.service.ts",
      `amount: this.field(role, "item.unitPrice", order.total),\n          overdue`,
      `amount: this.field("FINANCE", "item.unitPrice", order.total),\n          overdue`,
    ],
    [
      "a head with a link is taller than one without",
      M + "record.css",
      `.rec-list .dx-section-head .rec-link {\n  margin-block: -0.5rem;\n}\n`,
      ``,
    ],
    [
      "New order forgets the customer",
      M + "CustomerDetailPage.tsx",
      "const newOrder = `/orders/new${forCustomer}`;",
      'const newOrder = "/orders/new";',
    ],
  ],
  broken3: [
    [
      "a phone says nothing of the rest of a vendor's purchase order",
      M + "VendorDetailPage.tsx",
      "        phoneText={purchaseOrderPhoneText(t)}\n",
      "",
    ],
    [
      "a phone leaves out who asked for an SPR",
      M + "itemSupplyColumns.tsx",
      "        person: requestedBy,",
      '        person: "",',
    ],
    [
      "a phone does not say why the totals are hidden",
      M + "RecordTable.tsx",
      "        headerContent ? (\n          <div",
      "        headerContent === null ? (\n          <div",
    ],
    [
      "the search of a list without filters stops short of its row",
      "apps/web/src/components/common/data-table/data-table.css",
      "  .dt-filters > :first-child:has(+ .dt-tools) {\n    grid-column: 1 / -1;\n  }\n",
      "",
    ],
    [
      "the last words of a page, out of sight, are too pale",
      M + "record.css",
      ".rec-fact dt {\n  font-size: var(--type-12);\n  line-height: 1rem;\n  color: var(--muted-foreground);",
      ".rec-fact dt {\n  font-size: var(--type-12);\n  line-height: 1rem;\n  color: rgb(128 140 150 / 0.7);",
    ],
    [
      "the marks of a list touch their row's line",
      "apps/web/src/components/common/data-table/cells.ts",
      '    "px-3 py-2",',
      '    "px-3 py-0 h-6!",',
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
