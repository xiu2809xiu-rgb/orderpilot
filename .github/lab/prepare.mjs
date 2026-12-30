// "old-…": the web app's own files as they were before this branch, with the new tests beside them.
import { execFileSync } from "node:child_process";
if (process.argv[2]?.startsWith("old-")) {
  execFileSync("git", ["apply", "--whitespace=nowarn", "web-old.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
// The helper without one step: "no-room" for words under a button's room, "no-min" for what hides in a grid.
const STEPS = {
  "no-room": [
    'const UNDER_A_BUTTONS_ROOM = [".dx-person .truncate"];',
    'const UNDER_A_BUTTONS_ROOM = [".nothing"];',
  ],
  "no-min": [
    'if (css.getPropertyValue(side) === "auto") set(el, side, "0");',
    "void side;",
  ],
};
const step = STEPS[process.argv[2]];
if (step) {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const file = "apps/e2e/src/clear-view.ts";
  const parts = readFileSync(file, "utf8").split(step[0]);
  if (parts.length !== 2)
    throw new Error("the step to break is not there once");
  writeFileSync(file, parts.join(step[1]));
  console.log("BROKEN:", process.argv[2]);
}
