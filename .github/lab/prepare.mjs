// In the LAB only: it writes into the files it finds from where it is started.
// "old-helper" takes the mended line out again, so the new case has to fail.
import { readFileSync, writeFileSync } from "node:fs";
if (process.argv[2] === "old-helper") {
  const file = "apps/e2e/src/check-page.ts";
  const text = readFileSync(file, "utf8");
  const was = ' && motion.playState !== "finished"';
  if (text.split(was).length !== 2)
    throw new Error("the mended line is not there once");
  writeFileSync(file, text.split(was).join(""));
  console.log("the helper is the one of before");
}
