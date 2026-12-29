// The long waits (#729), broken on purpose once more: what the round before could not show.
// (a) Two breaks of one build stood in each other's way (the card after 4 s, and the file that ends with its page).
// (b) Longer words were noticed as other words, not as a second line.
import { readFileSync, writeFileSync } from "node:fs";
const S = "apps/web/src/";
const U = `${S}features/directions/screens/upload/`;
const C = `${S}components/common/`;
const BREAKS = {
  // Its machine never got past the first step in the round before.
  "broken-e": [
    [
      "a PO: the keyboard is lost when Cancel goes",
      `${U}ReadingStage.tsx`,
      `  const keepFocus = useKeepFocus(heading);\n`,
      `  useKeepFocus(heading);\n  const keepFocus = {};\n`,
    ],
    [
      "attach: the dialog stays open",
      `${S}features/orders/useAttachFile.ts`,
      `        toast.done(t("attachments.toast", { orderNo }));\n        onDone();\n`,
      `        toast.done(t("attachments.toast", { orderNo }));\n`,
    ],
    [
      "export: the tools of the list move",
      `${C}data-table/MoreMenu.tsx`,
      `          <span>{t("table.more")}</span>\n`,
      `          <span>{t("table.more")}</span>\n          {exporter?.running ? <FileText aria-hidden="true" /> : null}\n`,
    ],
  ],
  "broken-j": [
    [
      "left page: the file ends with it (1 of 2)",
      `${U}useDocumentUpload.ts`,
      `import { useCallback, useRef, useState } from "react";`,
      `import { useCallback, useEffect, useRef, useState } from "react";`,
    ],
    [
      "left page: the file ends with it (2 of 2)",
      `${U}useDocumentUpload.ts`,
      `  const cancel = useCallback(() => {\n`,
      `  useEffect(\n    () => () => {\n      running.current?.stop.abort();\n    },\n    [],\n  );\n  const cancel = useCallback(() => {\n`,
    ],
    // The same words, wider: only a phone has no room for them on one line.
    [
      "a PO: one of its moments needs a second line on a phone",
      `${S}locales/en/directions-intake.json`,
      `"pages": "Reading the pages",`,
      `"pages": "Reading${"\\u00a0".repeat(16)}the pages",`,
    ],
  ],
  "broken-k": [
    [
      "a PO: the bar goes back now and then",
      `${U}useDocumentUpload.ts`,
      `              setState((now) =>\n                now.phase === "sending" ? { ...now, sent } : now,\n              );\n`,
      `              setState((now) =>\n                now.phase === "sending"\n                  ? { ...now, sent: now.sent > 100_000 ? sent - 60_000 : sent }\n                  : now,\n              );\n`,
    ],
    [
      "export: its card stays when the file is there",
      `${C}data-table/useExport.ts`,
      `      work.end();\n      busy.current = false;\n`,
      `      busy.current = false;\n`,
    ],
  ],
  "broken-l": [
    [
      "a PO: the title does not take the keyboard's place",
      `${U}ReadingStage.tsx`,
      `    if (focusOnOpen) heading.current?.focus();\n`,
      `    if (focusOnOpen && documentId) heading.current?.focus();\n`,
    ],
    [
      "export: the bar says another share than the rows",
      `${C}data-table/useExport.ts`,
      `format === "xlsx" ? 2 : 1`,
      `2`,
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
