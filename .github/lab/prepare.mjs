// The gliding highlight (#729), fourth round: two parts of "at once" that only a browser can judge.
import { readFileSync, writeFileSync } from "node:fs";
const G = "apps/web/src/components/ui/glide.ts";
const BREAKS = {
  "broken-h": [
    [
      "the entry is not told to change at once",
      G,
      `  entry.dataset.glide = "still";\n`,
      ``,
    ],
  ],
  "broken-i": [
    [
      "the browser is not made to take the change in",
      G,
      `  getComputedStyle(entry).getPropertyValue("background-color");\n`,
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
