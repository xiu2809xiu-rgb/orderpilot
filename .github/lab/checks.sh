#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
web() { (cd apps/web && npx vitest run "$@"); }
api() { (cd apps/api && npx vitest run --project unit "$@"); }
case "$1" in
  static)
    pnpm --filter @orderpilot/api db:generate > /dev/null
    step pnpm typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/web/src apps/e2e apps/api/src/modules/checks
    step pnpm exec prettier --check apps/web apps/e2e apps/api/src/modules/checks docs CONTRIBUTING.md
    step pnpm check:dashes
    step api src/modules/checks
    ;;
  web*) step web --shard="${1#web}/3" ;;
  m*)
    pnpm --filter @orderpilot/api db:generate > /dev/null
    node mutants-run.mjs mutants.json "${1#m}" 7 | tee lab-out/result.txt ;;
esac
exit $status
