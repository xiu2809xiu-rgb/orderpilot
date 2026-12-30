// "old-…": this branch's tests on the reader of before.
import { execFileSync } from "node:child_process";
if ((process.argv[2] ?? "").startsWith("old-")) {
  execFileSync("git", ["apply", "--whitespace=nowarn", "app-old.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
