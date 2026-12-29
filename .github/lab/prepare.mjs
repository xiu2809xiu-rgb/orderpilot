// The one change the test needs since a demo sign-in no longer changes the
// roles (#730): its System admin signs in with a password. The version as it
// was pushed is kept beside it, so one job shows both results.
import { readFileSync, writeFileSync } from "node:fs";

const file = "apps/api/test/http/governance-tracker-list-prices.test.ts";
const asPushed = "apps/api/test/http/zz-as-pushed.test.ts";
let text = readFileSync(file, "utf8");
const put = (from, to) => {
  const parts = text.split(from);
  if (parts.length !== 2)
    throw new Error(`${parts.length - 1} matches of: ${from}`);
  text = parts.join(to);
};
const before = text;
put(
  'import { API, call, demoSignIn, type Browser } from "../support/auth.js";',
  'import {\n  adminByPassword,\n  API,\n  call,\n  demoSignIn,\n  type Browser,\n} from "../support/auth.js";',
);
put(
  '    for (const role of [...PRICES, ...NO_PRICES, "SYSTEM_ADMIN"] as const) {\n      sessions.set(role, await demoSignIn(t, role));\n    }\n',
  '    for (const role of [...PRICES, ...NO_PRICES] as const) {\n      sessions.set(role, await demoSignIn(t, role));\n    }\n    // A demo sign-in never changes the roles (#730).\n    sessions.set("SYSTEM_ADMIN", await adminByPassword(t));\n',
);
if (process.argv[2] === "try") {
  console.log("both places found once");
} else {
  writeFileSync(file, text);
  if (process.argv[2] === "test") writeFileSync(asPushed, before);
}
