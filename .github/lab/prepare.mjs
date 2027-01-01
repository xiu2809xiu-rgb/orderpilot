// "old-app": the form kit, the lines and the order form as they were before #828.
import { execFileSync } from "node:child_process";
if ((process.argv[2] ?? "") === "old-app") {
  execFileSync("git", ["apply", "--whitespace=nowarn", "old.patch"], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
