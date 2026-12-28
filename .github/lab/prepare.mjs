// The gliding highlight (#729), third round: a second highlight on the way, and the thin edge.
import { readFileSync, writeFileSync } from "node:fs";
const C = "apps/web/src/components/ui/glide.css";
const BREAKS = {
  "broken-c": [
    [
      "the picked entry has its own ground as well",
      C,
      `  --dx-current-bg: transparent;\n`,
      ``,
    ],
  ],
  "broken-f": [
    [
      "the picked entry has its own thin edge as well",
      C,
      `  --dx-current-shadow: none;\n`,
      ``,
    ],
  ],
  "broken-g": [
    [
      "the highlight has no thin edge on the way",
      C,
      `  box-shadow: var(--glide-edge);\n`,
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
