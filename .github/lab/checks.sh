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
shared() { (cd packages/shared && npx vitest run "$@"); }
web() { (cd apps/web && npx vitest run "$@"); }
faults() { BAIL=1 node mutants-run.mjs "$1" "$2" "$3" | tee lab-out/result.txt; }
case "$1" in
  api)
    step prepared
    step api test/http/spark test/http/ai-limit.test.ts src/modules/spark src/config src/bootstrap/openapi-document.test.ts
    step shared
    echo "API OK"
    ;;
  web) step web src/app/pages/settings src/features/directions/spark src/lib/useSettledText.test.ts src/app/shell src/app/pageWords.test.ts src/i18n.test.ts; echo "WEB OK" ;;
  types) step pnpm typecheck; step prepared; step pnpm api:check; echo "TYPES OK" ;;
  shared-*) step faults list-shared.json "${1#shared-}" 2; echo "FAULTS OK" ;;
  open-api) step prepared; step faults list-api.json 1 1; echo "FAULTS OK" ;;
  open-web) step faults list-web.json 1 1; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
