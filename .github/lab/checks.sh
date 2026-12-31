#!/usr/bin/env bash
# 230 step 2, on the finished code: the API's and the web's own tests, the packages, lint, types, the speed, and small faults in what changed.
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
measure() { (cd apps/api && npx vitest run test/database/zz-cabinet-measure.test.ts --testTimeout 1200000 --hookTimeout 1200000); }
unit() { BAIL=1 node mutants-run.mjs list-unit.json "$1" 2 | tee lab-out/result.txt; }
http() { node mutants-run.mjs list-http.json "$1" 5 | tee lab-out/result.txt; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  api-*) step prepared; step api "${1#api-}"; echo "API OK" ;;
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  rest) step prepared; step others; step pnpm build; step pnpm budget; echo "REST OK" ;;
  measure) cp zz-cabinet-measure.txt apps/api/test/database/zz-cabinet-measure.test.ts; step prepared; step measure; cat apps/api/lab-measure.txt | tee lab-out/measure.txt; echo "MEASURE OK" ;;
  unit-*) step prepared; step unit "${1#unit-}"; echo "FAULTS OK" ;;
  http-*) step prepared; step http "${1#http-}"; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
