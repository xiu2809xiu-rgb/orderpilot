// The fades (#729), broken on purpose: does page-fills.spec.ts notice?
import { readFileSync, writeFileSync } from "node:fs";
const S = "apps/web/src/";
const C = `${S}components/common/`;
const D = `${S}features/directions/screens/`;
const BREAKS = {
  "broken-a": [
    [
      "what has no place yet is seen (1 of 2)",
      `${S}styles/motion.css`,
      `.dx-late[data-held="yes"],\n`,
      `.dx-late-gone[data-held="yes"],\n`,
    ],
    [
      "what has no place yet is seen (2 of 2)",
      `${S}styles/motion.css`,
      `  ~ .dx-late:not([data-held]) {`,
      `  ~ .dx-late-gone:not([data-held]) {`,
    ],
  ],
  "broken-b": [
    [
      "Orders does not wait for what orders its rows",
      `${D}orders/useOrderRows.ts`,
      `    settling: [tracker, toConfirm, flow].some(\n      (query) => query.isPending && query.failureCount === 0,\n    ),\n`,
      `    settling: false,\n`,
    ],
    [
      "Customers asks for a word file late",
      `${S}features/master-data/CustomersPage.tsx`,
      `useTranslation(["master-data", "list-page", "form"])`,
      `useTranslation(["master-data", "form"])`,
    ],
    [
      "a draft opens before the facts of its lines",
      `${S}features/orders/lineFacts.ts`,
      `  return [stock, prices].some(\n    (query) => query.isLoading && query.failureCount === 0,\n  );\n`,
      `  void [stock, prices];\n  return false;\n`,
    ],
    [
      "it fades with less motion too",
      `${S}components/ui/melt.ts`,
      `  if (prefersReducedMotion() || document.hidden) return;\n`,
      `  if (prefersReducedMotion() && document.hidden) return;\n`,
    ],
  ],
  "broken-c": [
    [
      "words that are said again fade",
      `${S}components/ui/melt.ts`,
      `  if (said.has(words)) {\n    again.add(words);\n    return [];\n  }\n`,
      `  if (said.has(words)) {\n    again.add(words);\n  }\n`,
    ],
    [
      "the gallery's sample does not say that it is one",
      `${S}app/gallery/GalleryPieces.tsx`,
      `            <div data-sample="">\n`,
      `            <div>\n`,
    ],
  ],
  "broken-d": [
    [
      "a block has no line of its own",
      `${C}WordBlock.tsx`,
      `      {"\\u200b"}\n`,
      ``,
    ],
    [
      "the pictures take the press",
      `${S}components/ui/melt.css`,
      `  pointer-events: none;\n`,
      ``,
    ],
    [
      "the availability block is smaller than its word",
      `${S}app/pages/settings/AvailabilityRow.tsx`,
      `              {t("common:availability.values.AVAILABLE")}\n`,
      `              {"i"}\n`,
    ],
  ],
  "broken-e": [
    [
      "the head keeps no room for a count",
      `${C}PageHeader.tsx`,
      `        {waiting ? (\n`,
      `        {waiting === "record" ? (\n`,
    ],
    [
      "an order's page does not wait for its steps and tasks",
      `${D}order/useOrderRead.ts`,
      `    unread || lacksOrder || coming || flow.isLoading || action.coming,\n`,
      `    unread || lacksOrder,\n`,
    ],
  ],
  "broken-f": [
    [
      "the foot of a list never comes",
      `${C}data-table/Pagination.tsx`,
      `data-held={held ? "yes" : "no"}`,
      `data-held={held === "x" ? "no" : "yes"}`,
    ],
    [
      "a page that was left melts into the next one",
      `${S}components/ui/melt.ts`,
      `      if (block.element.isConnected || !room.isConnected) continue;\n`,
      `      if (block.element.isConnected) continue;\n`,
    ],
    [
      "the head of a new order's card is said otherwise",
      `${S}components/document-form/DocumentBones.tsx`,
      `            <Section title={titles?.header ?? t("sections.header")} work>\n`,
      `            <Section title={t("sections.lines")} work>\n`,
    ],
  ],
  "broken-g": [
    [
      "the block of an order's stage is lower than its words",
      `${D}order/OrderSkeleton.tsx`,
      `              <Skeleton className="mt-0.5 h-7 w-44" />\n`,
      `              <Skeleton className="mt-0.5 h-3 w-44" />\n`,
    ],
    [
      "the block of a record's sentence is lower than its words",
      `${S}features/master-data/RecordSkeleton.tsx`,
      `          <Skeleton className="h-8.5 w-52" />\n`,
      `          <Skeleton className="h-3 w-52" />\n`,
    ],
    [
      "Home's buttons do not wait for the tasks",
      `${D}home/HomeActions.tsx`,
      `<div className="dx-late flex flex-wrap items-center gap-3">`,
      `<div className="flex flex-wrap items-center gap-3">`,
    ],
    [
      "the block of a setting's line has one line on a phone too",
      `${S}components/parts/SettingRow.tsx`,
      `              waiting !== "short" && "max-sm:h-10",\n`,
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
