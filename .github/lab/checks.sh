#!/usr/bin/env bash
set -e
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
pnpm --filter @orderpilot/api db:generate > /dev/null
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
api() { (cd apps/api && node scripts/prepare.mjs client && npx vitest run "$@"); }
web() { (cd apps/web && npx vitest run "$@"); }
case "$1" in
  static)
    step pnpm typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/api/src apps/api/test apps/web/src apps/e2e packages/shared/src
    step pnpm exec prettier --check apps/api apps/web apps/e2e packages/shared docs
    step pnpm check:dashes
    ;;
  unit)
    step api --project unit
    step pnpm --filter @orderpilot/shared test
    step pnpm --filter @orderpilot/synthetic-data test
    ;;
  int*) step api --project integration --shard="${1#int}/4" ;;
  web*) step web --shard="${1#web}/6" ;;
  build)
    step pnpm api:check
    step node scripts/check-diagrams.mjs
    step pnpm --filter @orderpilot/web build
    (cd apps/web && node scripts/check-bundle-budget.mjs) || { echo "STEP FAILED: budget"; status=1; }
    ;;
esac
exit $status
