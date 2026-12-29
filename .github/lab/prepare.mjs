// The browser's variant, broken on purpose (#730): the padlock moves the tick out of its column's line.
import { readFileSync, writeFileSync } from "node:fs";
const FILE = "apps/web/src/features/governance/MatrixCell.tsx";
const FROM = `"absolute left-full ml-1"`;
const variant = process.argv[2];
if (variant === "try" || variant === "broken-line") {
  const text = readFileSync(FILE, "utf8").split("\r\n").join("\n");
  const n = text.split(FROM).length - 1;
  if (variant === "try") console.log(n === 1 ? "ok" : `${n} MATCHES`);
  else {
    if (n !== 1) throw new Error(`${n} matches`);
    writeFileSync(FILE, text.split(FROM).join(`"ml-1"`));
    console.log("changed on purpose: broken-line");
  }
}
