// #710's work as a patch, for every variant. "old-…": its tests on the code of before.
import { execFileSync } from "node:child_process";
const git = (...args) => execFileSync("git", args, { stdio: "inherit" });
git("apply", "--whitespace=nowarn", "changes.patch");
if ((process.argv[2] ?? "").startsWith("old-")) {
  const drafts = "apps/api/src/modules/drafts";
  git(
    "checkout",
    "HEAD",
    "--",
    ...[
      "domain/draft-order.ts",
      "domain/draft-prompt.ts",
      "draft-order.reader.ts",
      "drafts.mock-script.ts",
      "drafts.module.ts",
    ].map((file) => `${drafts}/${file}`),
  );
}
git("status", "--short");
