// The browser's variants, broken on purpose (#730): does governance.spec.ts notice?
import { spawnSync } from "node:child_process";
const which = { "broken-session": "me+issue", "broken-rule": "rule" }[
  process.argv[2]
];
if (process.argv[2] === "try")
  spawnSync(
    "node",
    [
      new URL("./break.mjs", import.meta.url).pathname.replace(
        /^\/([A-Z]:)/,
        "$1",
      ),
      "try",
    ],
    { stdio: "inherit" },
  );
if (which) {
  for (const one of which.split("+")) {
    const done = spawnSync("node", ["break.mjs", one], { stdio: "inherit" });
    if (done.status !== 0) process.exit(1);
  }
}
