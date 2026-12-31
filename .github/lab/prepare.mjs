// #230's work as a patch, for every variant.
import { execFileSync } from "node:child_process";
const git = (...args) => execFileSync("git", args, { stdio: "inherit" });
git("apply", "--whitespace=nowarn", "changes.patch");
git("status", "--short");
