// The question and its two buttons share one row (P-15 step 2).
import { readFileSync, writeFileSync } from "node:fs";
const BREAKS = {
  clean: [],
  narrow: [
    [
      "apps/web/src/app/shell/LiveUpdates.tsx",
      'wide && "flex-wrap",',
      'wide && "flex-nowrap",',
    ],
  ],
};
const variant = process.argv[2];
if (variant === "try") {
  for (const [name, edits] of Object.entries(BREAKS)) {
    for (const [file, from] of edits) {
      const n = readFileSync(file, "utf8").split(from).length - 1;
      console.log(n === 1 ? "ok  " : `${n} MATCHES`, name, file);
    }
  }
} else if (BREAKS[variant]) {
  for (const [file, from, to] of BREAKS[variant]) {
    const text = readFileSync(file, "utf8");
    if (text.split(from).length !== 2) throw new Error(`${variant}: no match`);
    writeFileSync(file, text.split(from).join(to));
  }
  console.log("changed on purpose:", variant);
}
