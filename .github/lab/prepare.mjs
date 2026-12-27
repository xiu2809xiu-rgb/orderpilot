// One deliberate break for each variant of the live updates (P-15 step 2).
import { readFileSync, writeFileSync } from "node:fs";
const web = "apps/web/src/";
const refresher = web + "lib/live/live-refresher.ts";
const connection = web + "lib/live/live-connection.ts";
const notice = web + "app/shell/LiveUpdates.tsx";
const query = web + "lib/query.ts";
const spec = "apps/e2e/tests/live-updates.spec.ts";
const measured = [
  spec,
  "    expect((await boxOf(notice)).height).toBeLessThan(120);\n",
  '    console.log("QUESTION", JSON.stringify(await boxOf(notice)), await notice.evaluate((box) => getComputedStyle(box).flexWrap), await notice.innerText());\n    await page.screenshot({ path: "../../lab-out/question.png" });\n    expect((await boxOf(notice)).height).toBeLessThan(120);\n',
];
const BREAKS = {
  clean: [measured],
  // The page hears of a change and does nothing.
  deaf: [
    [
      refresher,
      "      if (isAbout(query, lists)) this.#mark(query);\n",
      "      if (isAbout(query, lists) && query.state.dataUpdatedAt < 0)\n        this.#mark(query);\n",
    ],
  ],
  // What changed during the break is not asked for.
  forgets: [
    [
      connection,
      "      options.onOpen();\n",
      "      if (failures === 0) options.onOpen();\n",
    ],
  ],
  // Back on the network the page takes the new answer unseen, so there is nothing left to tell.
  unseen: [
    [
      query,
      "refetchOnReconnect: (query) => !waitsToBeAsked(query),",
      "refetchOnReconnect: (query) =>\n          !waitsToBeAsked(query) || query.isActive(),",
    ],
  ],
  // The question and its two buttons share one row.
  narrow: [
    [notice, 'wide && "flex-wrap",', 'wide && "flex-nowrap",'],
    measured,
  ],
  // The old wait is still running after the network has come back.
  oldwait: [
    [
      connection,
      "  function connect() {\n    clearTimeout(retry);\n",
      "  function connect() {\n",
    ],
  ],
  // A page is let go when it is 64 bytes behind.
  bytes: [
    [
      "apps/api/src/live/live-stream.ts",
      "MOST_UNREAD_BYTES = 64 * 1024;",
      "MOST_UNREAD_BYTES = 64;",
    ],
  ],
  // A table that the orders' pages read is not named for their list.
  gap: [
    [
      "apps/api/src/live/live-tables.ts",
      process.env.GAP_FROM ?? "",
      process.env.GAP_TO ?? "",
    ],
  ],
};
const GAP = readGap();
function readGap() {
  const text = readFileSync("apps/api/src/live/live-tables.ts", "utf8");
  const line = text
    .split("\n")
    .find((one) => one.trim().startsWith("SalesOrderLine:"));
  if (!line) throw new Error("no line for SalesOrderLine");
  return [
    "apps/api/src/live/live-tables.ts",
    line,
    line.replace('"orders"', '"drafts"'),
  ];
}
BREAKS.gap = [GAP];
const variant = process.argv[2];
if (variant === "try") {
  for (const [name, edits] of Object.entries(BREAKS)) {
    for (const [file, from, to] of edits) {
      const n = readFileSync(file, "utf8").split(from).length - 1;
      console.log(n === 1 && from !== to ? "ok  " : `${n} MATCHES`, name, file);
    }
  }
  console.log(GAP[1], "->", GAP[2]);
} else if (BREAKS[variant]) {
  for (const [file, from, to] of BREAKS[variant]) {
    const text = readFileSync(file, "utf8");
    if (text.split(from).length !== 2)
      throw new Error(`${variant}: ${text.split(from).length - 1} matches`);
    writeFileSync(file, text.split(from).join(to));
  }
  console.log("changed on purpose:", variant);
}
