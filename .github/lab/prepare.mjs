// Two faults of the row under the pointer (#727), put back on purpose.
import { readFileSync, writeFileSync } from "node:fs";
const M = "apps/web/src/features/master-data/record.css";
const BREAKS = {
  pale: [
    [
      "a link on the row under the pointer keeps the pale accent",
      M,
      `.rec-table tbody tr:hover a {\n  color: var(--accent-foreground);`,
      `.rec-table tbody tr:hover a {\n  color: var(--primary);`,
    ],
  ],
  clear: [
    [
      "the first cell of the lit row is clear, so what scrolls under it shows",
      M,
      `.rec-table tbody tr:hover > td.sticky {\n  background: var(--dx-hover-solid);`,
      `.rec-table tbody tr:hover > td.sticky {\n  background: var(--dx-hover-bg);`,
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
