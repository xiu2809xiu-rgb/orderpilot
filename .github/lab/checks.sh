#!/usr/bin/env bash
# #228, first round of the first pull request: every API and web test, the new tests on the old code,
# lint, types and the first load, and small automatic faults in the changed lines.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run --shard="$1/3"); }
web() { (cd apps/web && npx vitest run --shard="$1/2"); }
scripts() { node --test "scripts/**/*.test.mjs"; }
clean() { rm -f mutants-run.mjs list.json first.patch; }
case "$1" in
  api-*) step prepared; step api "${1#api-}"; echo "API OK" ;;
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  # The new tests on main's sources: they are meant to fail here, and the log says how.
  first)
    step prepared
    (cd apps/api && npx vitest run test/http/drafts-revise-po.test.ts --reporter=verbose) || echo "FIRST API: failed, as it should"
    (cd apps/web && npx vitest run src/features/drafts src/features/directions/screens/home/HomeNextAct.test.tsx src/features/directions/screens/order/OrderPage.action.test.tsx src/features/directions/screens/order/OrderPage.inFlow.test.tsx src/features/workflows/WorkflowsPage.test.tsx src/features/workflows/StockCheckPanel.test.tsx --reporter=verbose) || echo "FIRST WEB: failed, as it should" ;;
  lint) step clean; step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; step pnpm typecheck; step pnpm --filter @orderpilot/shared test; step scripts; step pnpm build; step pnpm budget; step pnpm api:check; echo "LINT OK" ;;
  faults-*) step prepared; BAIL=1 node mutants-run.mjs list.json "${1#faults-}" 3 | tee lab-out/result.txt; echo "FAULTS DONE" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
