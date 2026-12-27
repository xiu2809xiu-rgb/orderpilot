// The tip back under its button (#723): the test must see it now that it waits for the tip to settle.
import { readFileSync, writeFileSync } from "node:fs";
const file = "apps/web/src/features/directions/screens/home/TaskTip.tsx";
const from = `side={beside && wide ? "right" : "bottom"}`;
const text = readFileSync(file, "utf8");
const n = text.split(from).length - 1;
if (process.argv[2] === "try") console.log(n === 1 ? "ok" : `${n} MATCHES`);
if (process.argv[2] === "tip") {
  if (n !== 1) throw new Error(`${n} matches`);
  writeFileSync(file, text.split(from).join(`side="bottom"`));
  console.log("broken on purpose: tip");
}
