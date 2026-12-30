// "old-…": the API, the web app and the shared package as they were before this branch, with the new tests beside them.
import { execFileSync } from "node:child_process";
if (process.argv[2]?.startsWith("old-")) {
  execFileSync("git", ["apply", "--whitespace=nowarn", "app-old.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
