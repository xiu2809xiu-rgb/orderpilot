// "old-app": the whole app of main, with this branch's browser test and picture set.
import { execFileSync } from "node:child_process";
const variant = process.argv[2] ?? "";
if (variant === "old-app") {
  execFileSync("git", ["apply", "--whitespace=nowarn", "app-old.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
