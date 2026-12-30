#!/usr/bin/env bash
# #738: what the shortage of an order touches, with a database, and the same tests on the code of before.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
near() { (cd apps/api && npx vitest run src/modules/orders src/modules/workflows test/http/orders test/http/po-versions test/http/workflow test/http/home-counts test/http/order- test/http/hand-over test/http/governance-tracker test/http/spark-questions test/http/master-data); }
new() { (cd apps/api && npx vitest run src/modules/orders/orders.service.test.ts src/modules/workflows/domain/order-state-machine.test.ts test/http/orders-short-stock.test.ts); }
web() { (cd apps/web && npx vitest run --shard="$1/3"); }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  api) step prepared; step near; echo "API OK" ;;
  old-api) step prepared; step new; echo "NOTHING NOTICED THE OLD CODE" ;;
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
