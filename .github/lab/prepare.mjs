// "old-web": this branch's unit tests on the sources of before. "old-app": the whole web app of before, with the new browser tests.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const variant = process.argv[2] ?? "";
const PATCH = { "old-web": "web-old.patch", "old-app": "app-old.patch" }[
  variant
];
if (PATCH) {
  execFileSync("git", ["apply", "--whitespace=nowarn", PATCH], {
    stdio: "inherit",
  });
  if (variant === "old-app") {
    // Before, the page left a list that polls out of what it asks for when the stream opens, so there is no second answer to wait for.
    const file = "apps/e2e/tests/live-updates.spec.ts";
    const parts = readFileSync(file, "utf8").split(
      "  if (isTold) await expect.poll(() => answers).toBeGreaterThan(1);\n",
    );
    if (parts.length !== 2)
      throw new Error("the wait to leave out is not there once");
    writeFileSync(file, parts.join(""));
  }
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
