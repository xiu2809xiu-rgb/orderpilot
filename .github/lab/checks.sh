#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
case "$1" in
  test)
    step pnpm --filter @orderpilot/shared build
    step pnpm --filter @orderpilot/synthetic-data build
    step prepared
    echo "=== AS IT WAS PUSHED"
    if api --project integration test/http/zz-as-pushed.test.ts; then echo "AS PUSHED: PASSES"; else echo "AS PUSHED: FAILS"; fi
    echo "=== WITH THE ONE CHANGE"
    step api --project integration test/http/governance-tracker-list-prices.test.ts
    step npx prettier --check apps/api/test/http/governance-tracker-list-prices.test.ts
    step npx eslint --max-warnings 0 apps/api/test/http/governance-tracker-list-prices.test.ts
    echo "TEST OK"
    ;;
  build)
    step pnpm build
    step pnpm api:check
    step pnpm budget
    step pnpm typecheck
    echo "BUILD OK"
    ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
