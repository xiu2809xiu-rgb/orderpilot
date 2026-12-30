#!/usr/bin/env bash
# #773: the whole API suite with a database, this branch's tests on the code of before, and small faults in what changed.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run --shard="$1/4"); }
new() { (cd apps/api && npx vitest run src/modules/orders/orders.service.test.ts src/modules/master-data/master-data.entered-orders.test.ts test/http/orders-to-ship.test.ts test/http/orders-short-stock.test.ts); }
live() { (cd apps/api && npx vitest run test/http/orders-to-ship.test.ts test/http/master-data); }
faults() { BAIL=1 node mutants-run.mjs list.json "$1" 2 | tee lab-out/result.txt; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; step pnpm diagrams:check; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  api-*) step prepared; step api "${1#api-}"; echo "API OK" ;;
  old-api) step prepared; step new; echo "NOTHING NOTICED THE OLD CODE" ;;
  near) step prepared; step new; step live; echo "NEAR OK" ;;
  old-live) step prepared; step live; echo "NOTHING NOTICED THE OLD LIST" ;;
  faults-*) step prepared; step faults "${1#faults-}"; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
