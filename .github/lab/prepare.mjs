// "old-…": this branch's tests on the drafts module of before #710 (main at 408d21d15).
import { execFileSync } from "node:child_process";
const git = (...args) => execFileSync("git", args, { stdio: "inherit" });
if ((process.argv[2] ?? "").startsWith("old-")) {
  const drafts = "apps/api/src/modules/drafts";
  const files = [
    "domain/draft-order.ts",
    "domain/draft-prompt.ts",
    "draft-order.reader.ts",
    "drafts.mock-script.ts",
    "drafts.module.ts",
  ];
  git(
    "fetch",
    "--depth=1",
    "origin",
    "408d21d15ece9e677e591f3a5859eb68dad82860",
  );
  git(
    "checkout",
    "408d21d15ece9e677e591f3a5859eb68dad82860",
    "--",
    ...files.map((file) => `${drafts}/${file}`),
  );
}
git("status", "--short");
