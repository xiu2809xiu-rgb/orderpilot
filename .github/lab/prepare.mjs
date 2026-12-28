// The menus (#728), broken on purpose once more: the test of the rules had stopped before it reached this list.
import { readFileSync, writeFileSync } from "node:fs";
const W = "apps/web/src/";
const BREAKS = {
  "broken-h": [
    [
      "the lit row of a list to search keeps the pale accent",
      W + "components/ui/command.tsx",
      `data-[selected=true]:text-accent-foreground`,
      `data-[selected=true]:text-primary`,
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
