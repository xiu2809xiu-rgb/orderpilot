// "old-web": this branch's unit tests on the sources of before.
import { execFileSync } from "node:child_process";
if (process.argv[2] === "old-web") {
  execFileSync("git", ["apply", "--whitespace=nowarn", "web-old.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
