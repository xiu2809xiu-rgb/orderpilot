// The fault that the third run showed (#727), put back on purpose.
import { readFileSync, writeFileSync } from "node:fs";
const M = "apps/web/src/features/master-data/";
const BREAKS = {
  broken: [
    [
      "a link on the row under the pointer keeps the pale accent",
      M + "record.css",
      `.rec-table tbody tr:hover a {\n  color: var(--accent-foreground);`,
      `.rec-table tbody tr:hover a {\n  color: var(--primary);`,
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
