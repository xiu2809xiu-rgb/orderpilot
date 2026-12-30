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
  api) step prepared; step api test/http/spark test/http/ai-limit.test.ts test/http/ai.test.ts eval/spark src/modules/spark src/modules/ai; echo "API OK" ;;
  library) step prepared; step api test/http/zz-spark-library.test.ts; echo "LIBRARY OK" ;;
  types) rm apps/api/test/http/zz-spark-library.test.ts; step pnpm typecheck; step prepared; step pnpm api:check; echo "TYPES OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
