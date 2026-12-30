#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure (see lab/menus5/checks.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
case "$1" in
  api) step prepared; step api test/http/master-data.test.ts test/http/spark test/http/orders src/modules/master-data src/modules/spark src/modules/orders; echo "API OK" ;;
  old)
    step prepared
    step node old-rule.mjs
    git diff --stat
    echo "=== the tests on the old rule"
    if api src/modules/master-data/domain/search.test.ts test/http/master-data.test.ts test/http/spark-tools.test.ts --reporter=verbose; then echo "STEP FAILED: no test noticed the old rule"; exit 1; fi
    echo "OLD RULE NOTICED"
    ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
