#!/usr/bin/env bash
# The rule of #756 on a real database, and the same tests with the rule as it was before.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
FILES="test/http/audit-viewer.test.ts test/http/audit-viewer-polish.test.ts test/http/operation-log.test.ts test/http/home-counts.test.ts src/audit src/modules/audit"
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run $FILES); }
case "$1" in
  api)
    step prepared
    step api
    echo "API OK"
    step node old-rule.mjs
    step pnpm --filter @orderpilot/shared build
    set +e
    echo "=== WITH THE OLD RULE"
    (cd packages/shared && npx vitest run src/audit-viewer) 2>&1 | grep -aE "×|Tests |Test Files"
    api 2>&1 | grep -aE "×|Tests |Test Files"
    echo "BREAKS DONE"
    ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
