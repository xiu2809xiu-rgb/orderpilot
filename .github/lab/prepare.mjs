// Hold to confirm (#729, ADR 0124), broken on purpose: does hold-to-confirm.spec.ts notice?
// The part of the key test that is new: a key confirms with two presses.
import { readFileSync, writeFileSync } from "node:fs";
const S = "apps/web/src/components/common/";
export const BREAKS = {
  "broken-i": [
    [
      "the second press of Space or Enter is a first one again",
      `${S}useHold.ts`,
      `    const isSecond = at.current === "once";`,
      `    const isSecond = at.current === "once" && by !== " " && by !== "Enter";`,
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
