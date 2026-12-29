#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure (see lab/menus5/checks.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
shared() { (cd packages/shared && npx vitest run "$@"); }
case "$1" in
  api)
    step prepared
    step api test/http/spark test/http/ai-limit.test.ts src/modules/spark src/config/help-guide.test.ts src/bootstrap/openapi-document.test.ts
    step shared src/help src/spark.test.ts src/audit-viewer
    echo "API OK"
    ;;
  types) step pnpm typecheck; step prepared; step pnpm api:check; echo "TYPES OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
