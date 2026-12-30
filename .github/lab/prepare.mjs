// "old-…": this branch's tests on the code of before; "old-live": only the line about live lists taken back.
import { execFileSync } from "node:child_process";
const patch = { "old-api": "app-old.patch", "old-live": "live-old.patch" }[
  process.argv[2] ?? ""
];
if (patch) {
  execFileSync("git", ["apply", "--whitespace=nowarn", patch], {
    stdio: "inherit",
  });
  console.log(execFileSync("git", ["status", "--short"], { encoding: "utf8" }));
}
