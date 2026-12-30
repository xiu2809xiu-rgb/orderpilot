// "old-app": the web app as it is on main. "before": as it was right before the phone's mends.
import { execFileSync } from "node:child_process";
const patch = { "old-app": "web-old.patch", before: "web-before.patch" }[
  process.argv[2]
];
if (patch) {
  execFileSync("git", ["apply", "--whitespace=nowarn", patch], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
