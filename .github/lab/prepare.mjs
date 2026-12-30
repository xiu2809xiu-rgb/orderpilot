// "old": the test file as it is on main.
import { execFileSync } from "node:child_process";
if (process.argv[2] === "old") {
  execFileSync("git", ["apply", "-R", "--whitespace=nowarn", "new.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
