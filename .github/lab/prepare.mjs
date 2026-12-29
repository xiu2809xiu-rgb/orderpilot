// The browser's variants, broken on purpose (#730): each time one of the
// marks of a column leaves the column's line.
import { readFileSync, writeFileSync } from "node:fs";
const FILE = "apps/web/src/features/governance/MatrixCell.tsx";
const FROM = `className={cn((canManage || granted) && "absolute left-full ml-1")}`;
const BREAKS = {
  // The lock takes room everywhere.
  "broken-line": `className={cn((canManage || granted) && "ml-1")}`,
  // The lock stands beside an empty place as well.
  "broken-alone": `className={cn("absolute left-full ml-1")}`,
  // The lock takes room beside the tick of whoever only reads.
  "broken-reader": `className={cn(canManage && "absolute left-full ml-1")}`,
  // The lock takes room beside a switch that is off.
  "broken-admin": `className={cn(granted && "absolute left-full ml-1")}`,
};
const variant = process.argv[2];
const text = readFileSync(FILE, "utf8").split("\r\n").join("\n");
const n = text.split(FROM).length - 1;
if (variant === "try") console.log(n === 1 ? "ok" : `${n} MATCHES`);
else if (BREAKS[variant]) {
  if (n !== 1) throw new Error(`${n} matches`);
  writeFileSync(FILE, text.split(FROM).join(BREAKS[variant]));
  console.log(`changed on purpose: ${variant}`);
}
