// The browser's variants, broken on purpose (#731): does demo-reset.spec.ts notice?
import { spawnSync } from "node:child_process";
const which = {
  "broken-old": "old",
  "broken-always": "always",
  "broken-drafts": "drafts",
  "broken-back": "back",
  "broken-note": "note",
}[process.argv[2]];
if (which) {
  const done = spawnSync("node", ["break.mjs", which], { stdio: "inherit" });
  if (done.status !== 0) process.exit(1);
}
