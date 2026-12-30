#!/usr/bin/env bash
# #710, on the finished code: the API's and the web's own tests, the packages, lint, types, the first load, this branch's tests on the code of before, and small faults in what changed.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run --shard="$1/4"); }
web() { (cd apps/web && npx vitest run --shard="$1/3"); }
others() { pnpm -r --if-present --filter '!@orderpilot/api' --filter '!@orderpilot/web' test; }
drafts() { (cd apps/api && npx vitest run test/http/drafts-customer-words.test.ts test/http/drafts-ai.test.ts); }
faults() { BAIL=1 node mutants-run.mjs list.json "$1" 3 | tee lab-out/result.txt; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  api-*) step prepared; step api "${1#api-}"; echo "API OK" ;;
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  rest) step prepared; step others; step pnpm build; step pnpm budget; echo "REST OK" ;;
  old-api) step prepared; step drafts; echo "NOTHING NOTICED THE OLD WORDS" ;;
  faults-*) step prepared; cp list.json lab-out/list.json; step faults "${1#faults-}"; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
