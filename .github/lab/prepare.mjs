// "old-…": the web app's own files as they were before this branch, with the new tests beside them.
import { execFileSync } from "node:child_process";
if (process.argv[2]?.startsWith("old-")) {
  execFileSync("git", ["apply", "--whitespace=nowarn", "web-old.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
// "no-room": the helper without the step for words under a button's room.
if (process.argv[2] === "no-room") {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const file = "apps/e2e/src/clear-view.ts";
  const parts = readFileSync(file, "utf8").split(
    'const UNDER_A_BUTTONS_ROOM = [".dx-person .truncate"];',
  );
  if (parts.length !== 2)
    throw new Error("the step to break is not there once");
  writeFileSync(file, parts.join('const UNDER_A_BUTTONS_ROOM = [".nothing"];'));
  console.log("BROKEN: words stay under the room of a button");
}
