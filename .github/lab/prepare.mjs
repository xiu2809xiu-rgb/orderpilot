// One deliberate break for each browser variant of the live updates (P-15 step 2).
import { readFileSync, writeFileSync } from "node:fs";
const web = "apps/web/src/";
const refresher = web + "lib/live/live-refresher.ts";
const connection = web + "lib/live/live-connection.ts";
const notice = web + "app/shell/LiveUpdates.tsx";
const shell = web + "app/shell/shell.css";
const form = web + "components/document-form/document-form.css";
const query = web + "lib/query.ts";
const BREAKS = {
  // The page hears of a change and does nothing.
  deaf: [
    refresher,
    "      if (isAbout(query, lists)) this.#mark(query);\n",
    "      if (isAbout(query, lists) && query.state.dataUpdatedAt < 0)\n        this.#mark(query);\n",
  ],
  // What changed during the break is not asked for.
  forgets: [
    connection,
    "      options.onOpen();\n",
    "      if (failures === 0) options.onOpen();\n",
  ],
  // Back on the network the page takes the new answer unseen, so there is nothing left to tell.
  unseen: [
    query,
    "refetchOnReconnect: (query) => !waitsToBeAsked(query),",
    "refetchOnReconnect: (query) =>\n          !waitsToBeAsked(query) || query.isActive(),",
  ],
  // The control that has the focus stays behind the notice.
  hides: [
    notice,
    "    if (element) keepInSight(element);\n",
    '    if (element?.id === "never") keepInSight(element);\n',
  ],
  // The question and its two buttons share one row.
  narrow: [notice, 'wide && "flex-wrap",', 'wide && "flex-nowrap",'],
  // No room at the foot of the page, so nothing can be scrolled clear of the notice.
  noroom: [
    shell,
    ".dx-main:has(+ .dx-changed[data-open]) {",
    ".dx-main:has(+ .dx-never[data-open]) {",
  ],
  // The notice opens near the top, where the form's bar is.
  covers: [
    notice,
    "absolute inset-x-s2 bottom-s1 flex",
    "absolute inset-x-s2 bottom-[680px] flex",
  ],
  // The form's bar is at the foot, where the notice opens.
  barbelow: [
    form,
    "  position: sticky;\n  top: calc(-1 * var(--df-gutter));\n",
    "  position: fixed;\n  bottom: 0;\n  left: 0;\n",
  ],
};
const variant = process.argv[2];
if (variant === "try") {
  for (const [name, [file, from]] of Object.entries(BREAKS)) {
    const n = readFileSync(file, "utf8").split(from).length - 1;
    console.log(n === 1 ? "ok  " : `${n} MATCHES`, name);
  }
} else if (BREAKS[variant]) {
  const [file, from, to] = BREAKS[variant];
  const text = readFileSync(file, "utf8");
  if (text.split(from).length !== 2)
    throw new Error(`${variant}: ${text.split(from).length - 1} matches`);
  writeFileSync(file, text.split(from).join(to));
  console.log("broken on purpose:", variant);
}
