// The web folder as it was before #828, tests too, so that it builds.
import { execFileSync } from "node:child_process";
if ((process.argv[2] ?? "") === "old-app") {
  execFileSync("git", ["apply", "--whitespace=nowarn", "old.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
