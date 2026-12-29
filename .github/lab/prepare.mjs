// The fades (#729), broken on purpose, second round: does page-fills.spec.ts notice?
import { readFileSync, writeFileSync } from "node:fs";
const S = "apps/web/src/";
const C = `${S}components/common/`;
const D = `${S}features/directions/screens/`;
const RULE = `:has([data-slot="skeleton"], .dx-bone):not(:has([data-sample]))
  ~ .dx-late:not([data-held], :focus-within) {`;
export const BREAKS = {
  "broken-a": [
    [
      "a block has no line of its own",
      `${C}WordBlock.tsx`,
      `      {"\\u200b"}\n`,
      ``,
    ],
    [
      "the block of an order's stage is lower than its words",
      `${D}order/OrderSkeleton.tsx`,
      `<Skeleton className="mt-0.5 h-7 w-44" />`,
      `<Skeleton className="mt-0.5 h-3 w-44" />`,
    ],
  ],
  "broken-b": [
    [
      "the block of a record's sentence is lower than its words",
      `${S}features/master-data/RecordSkeleton.tsx`,
      `className="my-0.5 h-7.5 w-52"`,
      `className="my-0.5 h-3 w-52"`,
    ],
    [
      "Home's buttons do not wait for the tasks",
      `${D}home/HomeActions.tsx`,
      `<div className="dx-late flex flex-wrap items-center gap-3">`,
      `<div className="flex flex-wrap items-center gap-3">`,
    ],
  ],
  "broken-c": [
    [
      "the foot of a list never comes",
      `${C}data-table/Pagination.tsx`,
      `data-held={held ? "yes" : "no"}`,
      `data-held="yes"`,
    ],
    [
      "a page that was left melts into the next one",
      `${S}components/ui/melt.ts`,
      `      if (block.element.isConnected || !room.isConnected) continue;\n`,
      `      if (block.element.isConnected) continue;\n`,
    ],
  ],
  "broken-d": [
    [
      "the first card of a new order is said otherwise while it waits",
      `${S}components/document-form/DocumentBones.tsx`,
      `<Section title={titles?.header ?? t("sections.header")} work>`,
      `<Section title={t("sections.lines")} work>`,
    ],
    [
      "the exception of the samples stands inside of :has()",
      `${S}styles/motion.css`,
      RULE,
      `:has(:is([data-slot="skeleton"], .dx-bone):not([data-sample] *))
  ~ .dx-late:not([data-held], :focus-within) {`,
    ],
  ],
  "broken-e": [
    [
      "a part that somebody's keyboard stands in goes",
      `${S}styles/motion.css`,
      RULE,
      `:has([data-slot="skeleton"], .dx-bone):not(:has([data-sample]))
  ~ .dx-late:not([data-held]) {`,
    ],
    [
      "an order's grey badge is as low as its words",
      `${D}order/OrderSkeleton.tsx`,
      `<div className="flex items-center pointer-coarse:min-h-11">`,
      `<div className="flex items-center">`,
    ],
  ],
  "broken-f": [
    [
      "the frame of what the form says first runs out of a phone",
      `${S}components/document-form/DocumentBones.tsx`,
      `<div className="grid grid-cols-1 gap-s2 rounded-md border px-s2 py-s2">`,
      `<div className="grid gap-s2 rounded-md border px-s2 py-s2">`,
    ],
    [
      "a grey row on a phone has one line less",
      `${C}data-table/LoadingRows.tsx`,
      `  "h-6 w-18 rounded-(--radius-pill) md:hidden",\n`,
      ``,
    ],
    [
      "the buttons under a document do not wait for its fields",
      `${D}upload/ReadingActions.tsx`,
      `<div className="dx-late flex min-h-9 flex-wrap items-center gap-3 pointer-coarse:min-h-11">`,
      `<div className="flex min-h-9 flex-wrap items-center gap-3 pointer-coarse:min-h-11">`,
    ],
  ],
  "broken-g": [
    [
      "a column that most rows leave empty has a grey block",
      `${S}features/master-data/VendorsPage.tsx`,
      `      placeholder: null,\n`,
      ``,
    ],
    [
      "the note of a customer's first card has one line",
      `${S}features/master-data/CustomerDetailPage.tsx`,
      `        note: 2,\n`,
      `        note: 1,\n`,
    ],
    [
      "the blocks of the gallery's samples hold back what lies under them",
      `${S}styles/motion.css`,
      RULE,
      `:has([data-slot="skeleton"], .dx-bone)
  ~ .dx-late:not([data-held], :focus-within) {`,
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
