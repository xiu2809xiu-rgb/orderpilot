// The long waits (#729), broken on purpose, to see that tests/long-waits.spec.ts notices.
// A test stops at its first fault, so each fault that only one test can see has a build of its own.
import { readFileSync, writeFileSync } from "node:fs";
const S = "apps/web/src/";
const U = `${S}features/directions/screens/upload/`;
const C = `${S}components/common/`;
const BREAKS = {
  "broken-a": [
    [
      "a PO: the card is drawn anew once the file is stored",
      `${U}UploadScreen.tsx`,
      `documentId === null || documentId === own ? "own" : documentId`,
      `documentId ?? "own"`,
    ],
    [
      "attach: the bar never fills",
      `${S}features/orders/ChosenFile.tsx`,
      `value={(wait?.share ?? 1) * 50}`,
      `value={0}`,
    ],
    [
      "export: ends when its list is left (1 of 3)",
      `${C}data-table/useExport.ts`,
      `import { useRef, useState } from "react";`,
      `import { useEffect, useRef, useState } from "react";`,
    ],
    [
      "export: ends when its list is left (2 of 3)",
      `${C}data-table/useExport.ts`,
      `  const busy = useRef(false);\n`,
      `  const busy = useRef(false);\n  const gone = useRef(false);\n  useEffect(\n    () => () => {\n      gone.current = true;\n    },\n    [],\n  );\n`,
    ],
    [
      "export: ends when its list is left (3 of 3)",
      `${C}data-table/useExport.ts`,
      `      if (work.isOver()) return;\n`,
      `      if (work.isOver() || gone.current) return;\n`,
    ],
  ],
  "broken-b": [
    [
      "a PO: the light runs also with less motion",
      `${C}progress-bar.css`,
      `  .pb-part[data-running]::before {\n    content: none;\n  }\n`,
      ``,
    ],
    [
      "cancel: the file goes on",
      `${U}useDocumentUpload.ts`,
      `if (now && !now.whole) now.stop.abort();`,
      `if (now && !now.whole) setState(IDLE);`,
    ],
    [
      "left page: its address names the document",
      `${U}useDocumentUpload.ts`,
      `        setState({ phase: "stored", document: answer.data });\n`,
      `        setState({ phase: "stored", document: answer.data });\n        window.history.replaceState(\n          window.history.state,\n          "",\n          \`?document=\${answer.data.id}\`,\n        );\n`,
    ],
  ],
  "broken-c": [
    [
      "a PO: Read shows no ring",
      `${U}ReadBar.tsx`,
      `progress={sending ? "working" : "idle"}`,
      `progress="idle"`,
    ],
    [
      "attach: no bar",
      `${S}features/orders/ChosenFile.tsx`,
      `const slow = useLongerThan(busy, BAR_AFTER_MS);`,
      `const slow = useLongerThan(false, BAR_AFTER_MS);`,
    ],
    [
      "export: nobody counts its rows",
      `${C}data-table/useExport.ts`,
      `            work.tell(done, total);\n`,
      `            work.tell(0, total + done * 0);\n`,
    ],
  ],
  "broken-d": [
    [
      "a PO: words above the bar push it down",
      `${U}ReadingStage.tsx`,
      `        {/* One bar from the first byte to the last field. */}\n`,
      `        {long ? <p>{t("wait.over")}</p> : null}\n`,
    ],
    [
      "cancel: the form has lost its file",
      `${U}AddStage.tsx`,
      `    if (document) remove(first.id);\n`,
      `    remove(first.id);\n    void document;\n`,
    ],
    [
      "export: nothing says that the file is there",
      `${C}data-table/useExport.ts`,
      `      toast.done(t("table.exportDone"));\n`,
      ``,
    ],
  ],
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
  "broken-f": [
    [
      "a PO: how far it is, in pale words",
      `${C}WorkBar.tsx`,
      `className="fs-14 text-muted-foreground tabular-nums"`,
      `className="fs-14 text-muted-foreground tabular-nums"\n          style={{ color: "#b9c4cb" }}`,
    ],
    [
      "attach: the size of the file in pale words",
      `${S}features/orders/ChosenFile.tsx`,
      `<span className="numeral text-muted-foreground">`,
      `<span className="numeral text-muted-foreground" style={{ color: "#b9c4cb" }}>`,
    ],
    [
      "export: the rows in pale words",
      `${C}WorkCard.tsx`,
      `<p aria-hidden="true" className="text-muted-foreground tabular-nums">`,
      `<p aria-hidden="true" className="text-muted-foreground tabular-nums" style={{ color: "#b9c4cb" }}>`,
    ],
  ],
  "broken-g": [
    [
      "a PO: words too long for a phone",
      `${S}locales/en/directions-intake.json`,
      `"pages": "Reading the pages"`,
      `"pages": "Reading the pages with a model"`,
    ],
    [
      "export: its words are cut",
      `${C}WorkCard.tsx`,
      `<p className="font-medium">{label}</p>`,
      `<p className="max-w-16 truncate font-medium">{label}</p>`,
    ],
  ],
  "broken-h": [
    [
      "a PO: the page hears nothing of what has left",
      `${S}lib/api/send-with-progress.ts`,
      `      onSent(event.loaded);\n`,
      `      if (event.loaded < 0) onSent(event.loaded);\n`,
    ],
    [
      "export: a second one starts beside the first",
      `${C}data-table/MoreMenu.tsx`,
      `              off={Boolean(blocked) || exporter.running}\n              reasonId={reasonId}\n              onRun={() => void exporter.run("csv")}\n`,
      `              off={Boolean(blocked)}\n              reasonId={reasonId}\n              onRun={() => void exporter.run("csv")}\n`,
    ],
  ],
  "broken-i": [
    [
      "a PO: the card comes only after four seconds",
      `${U}UploadScreen.tsx`,
      `const CARD_AFTER_MS = 400;`,
      `const CARD_AFTER_MS = 4_000;`,
    ],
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
  ],
  // For the unit test of the same page.
  gone: [
    [
      "a document that is gone is asked about with every change",
      `${U}useDocumentReading.ts`,
      `      enabled: (q) => documentId !== null && !isGone(q.state.error),\n      refetchInterval: (q) =>\n        isStillWorking(q.state.data?.data.status) ? READING_POLL_MS : false,\n`,
      `      enabled: documentId !== null,\n      refetchInterval: (q) =>\n        !isGone(q.state.error) && isStillWorking(q.state.data?.data.status)\n          ? READING_POLL_MS\n          : false,\n`,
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
