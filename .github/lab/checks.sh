#!/usr/bin/env bash
# #787: every test at an hour of the night, the old test of the turns, and the web's tests with a pause after each wait.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
case "$1" in scripts | old-scripts) ;; *)
  step pnpm --filter @orderpilot/shared build
  step pnpm --filter @orderpilot/synthetic-data build
  step pnpm --filter @orderpilot/synthetic-documents build ;;
esac
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run --shard="$1/4"); }
web() { (cd apps/web && npx vitest run --shard="$1/3"); }
others() { pnpm -r --if-present --filter '!@orderpilot/api' --filter '!@orderpilot/web' test; }
# After each wait a test stands still for a moment, as on a busy machine. A state that nobody holds is over then.
slowly() {
  node -e '
    const fs = require("fs"); const f = "apps/web/src/test/setup.ts"; const s = fs.readFileSync(f, "utf8");
    const put = (text, was, now) => { if (text.split(was).length !== 2) throw new Error("not found once: " + was); return text.split(was).join(now); };
    let t = put(s, "const nextTurn = globalThis.setImmediate;\n", "const nextTurn = globalThis.setImmediate;\nconst later = globalThis.setTimeout;\n");
    t = put(t, "      nextTurn(resolve);\n", "      nextTurn(() => later(resolve, 60));\n");
    fs.writeFileSync(f, t);'
  git diff
}
case "$1" in
  scripts) step node --test "scripts/**/*.test.mjs"; echo "SCRIPTS OK" ;;
  old-scripts) step cp old-server-scripts.test.mjs scripts/deploy/server-scripts.test.mjs; step node --test scripts/deploy/server-scripts.test.mjs; echo "NOTHING NOTICED THE OLD TEST" ;;
  api-*) step prepared; step api "${1#api-}"; echo "API OK" ;;
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  slow-*) step slowly; step web "${1#slow-}"; echo "SLOW WEB OK" ;;
  rest) step prepared; step others; step pnpm build; step pnpm budget; echo "REST OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
