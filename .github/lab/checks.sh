#!/usr/bin/env bash
set -e
mkdir -p lab-out
pnpm --filter @orderpilot/shared build
pnpm --filter @orderpilot/synthetic-data build
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
web() { (cd apps/web && npx vitest run "$@"); }
case "$1" in
  web1) step web --shard=1/2 ;;
  web2) step web --shard=2/2 ;;
  static)
    step pnpm --filter @orderpilot/web exec eslint . --max-warnings 0
    step pnpm --filter @orderpilot/e2e exec eslint . --max-warnings 0
    step pnpm --filter @orderpilot/e2e typecheck
    step pnpm --filter @orderpilot/web build
    step pnpm budget
    step pnpm format:check
    step pnpm check:dashes
    ;;
esac
exit $status
