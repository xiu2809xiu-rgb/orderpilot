#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure (see lab/menus5/checks.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
faults() { BAIL=1 node mutants-run.mjs "$1" "$2" "$3" | tee lab-out/result.txt; }
case "$1" in
  api)
    step prepared
    step api test/http/workflow-reminders.test.ts test/http/home-counts.test.ts test/http/site-use.test.ts src/bootstrap/openapi-document.test.ts src/modules/workflows
    echo "API OK"
    ;;
  types) step pnpm typecheck; step prepared; step pnpm api:check; echo "TYPES OK" ;;
  faults-api) step prepared; step faults list-api.json 1 1; echo "FAULTS OK" ;;
  faults-web-*) step faults list-web.json "${1#faults-web-}" 2; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
