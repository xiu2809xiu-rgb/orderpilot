// One deliberate break for each browser variant of the live updates (P-15 step 2).
import { readFileSync, writeFileSync } from "node:fs";
const web = "apps/web/src/";
const refresher = web + "lib/live/live-refresher.ts";
const connection = web + "lib/live/live-connection.ts";
const hook = web + "lib/live/useLiveUpdates.ts";
const notice = web + "app/shell/LiveUpdates.tsx";
const shell = web + "app/shell/shell.css";
const form = web + "components/document-form/document-form.css";
const query = web + "lib/query.ts";
const streams = "apps/api/src/live/live-streams.ts";
const BREAKS = {
  // The server never tells: the list and the record page stay old.
  silent: [
    streams,
    "    for (const stream of this.streams) stream.tell(lists);\n",
    "    void lists;\n",
  ],
  // The page hears of a change and does nothing.
  deaf: [
    refresher,
    "      if (isAbout(query, lists)) this.#mark(query);\n",
    "      if (isAbout(query, lists) && query.state.dataUpdatedAt < 0)\n        this.#mark(query);\n",
  ],
  // The page loads itself again instead of asking.
  reloads: [
    hook,
    "        refresher.told(lists);\n",
    "        if (lists.length > 0) window.location.reload();\n",
  ],
  // Any change of the list is news on a record page.
  sameisnews: [
    refresher,
    `if (state.status === "success" && looksTheSame(state.data, data)) {`,
    `if (\n      state.status === "success" &&\n      this.#rounds < -1000 &&\n      looksTheSame(state.data, data)\n    ) {`,
  ],
  // The notice takes room, so the page moves under a press.
  moves: [
    notice,
    `className="dx-changed relative z-30 h-0"`,
    `className={open ? "dx-changed relative z-30 h-12" : "dx-changed relative z-30 h-0"}`,
  ],
  // Typed words are dropped without a question.
  noquestion: [
    notice,
    "if (!sure && anyFormDirty()) {",
    "if (!sure && anyFormDirty() && latest < 0) {",
  ],
  // The new answer is there, and the form keeps its copy of the old one.
  noredraw: [notice, "    onShown();\n", "    if (latest < 0) onShown();\n"],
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
