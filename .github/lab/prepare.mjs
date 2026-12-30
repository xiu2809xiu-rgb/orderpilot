// "old-web": this branch's unit tests on the sources of before. "old-app": the whole web app of before, with the new browser tests.
import { execFileSync } from "node:child_process";
const variant = process.argv[2] ?? "";
const PATCH = { "old-web": "web-old.patch", "old-app": "app-old.patch" }[
  variant
];
if (PATCH) {
  execFileSync("git", ["apply", "--whitespace=nowarn", PATCH], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
