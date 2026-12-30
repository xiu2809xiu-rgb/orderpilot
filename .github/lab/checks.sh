#!/usr/bin/env bash
# #787, fourth round, with the last changed test: lint, types, the web's tests as they are, with a short and with a long pause after each wait, and one fault for each changed test.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
web() { (cd apps/web && npx vitest run --shard="$1" "${@:2}"); }
# After each wait a test stands still for a moment, as on a busy machine. A state that nobody holds is over then.
pause() {
  PAUSE="$1" node -e '
    const fs = require("fs"); const f = "apps/web/src/test/setup.ts"; const s = fs.readFileSync(f, "utf8");
    const put = (text, was, now) => { if (text.split(was).length !== 2) throw new Error("not found once: " + was); return text.split(was).join(now); };
    let t = put(s, "const nextTurn = globalThis.setImmediate;\n", "const nextTurn = globalThis.setImmediate;\nconst later = globalThis.setTimeout;\n");
    t = put(t, "      nextTurn(resolve);\n", "      nextTurn(() => later(resolve, " + Number(process.env.PAUSE) + "));\n");
    fs.writeFileSync(f, t);'
  git diff -- apps/web/src/test/setup.ts
}
# The words of the Attach panel are asked for in two places, and both load them with the page.
unasked() {
  sed -i '/^  "directions-orders",$/d' apps/web/src/features/orders/orderFormWords.ts
  sed -i 's/useTranslation(\["orders", "directions-orders"\])/useTranslation("orders")/' apps/web/src/features/orders/OrderDocument.tsx
  git diff --stat
}
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; echo "TYPES OK" ;;
  web-*) step web "${1#web-}/3"; echo "WEB OK" ;;
  slow-*) step pause 60; step web "${1#slow-}/3"; echo "SLOW WEB OK" ;;
  long-*) step pause 400; step web "${1#long-}/4" --testTimeout 90000; echo "LONG WEB OK" ;;
  faults) step node mutants-run.mjs list.json 1 1; echo "FAULTS DONE" ;;
  words) step unasked; if (cd apps/web && npx vitest run src/features/orders/NewOrderPage.words.test.tsx); then echo "STEP FAILED: nothing noticed it"; exit 1; else echo "WORDS NOTICED"; fi ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
