#!/usr/bin/env bash
# The faults that no test noticed in round bell1, with the tests written since.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
web() { (cd apps/web && npx vitest run "$@"); }
faults() { BAIL=1 node mutants-run.mjs "$1" 1 1 | tee -a lab-out/result.txt; }
case "$1" in
  again)
    step prepared
    step api test/http/workflow-reminders.test.ts test/http/home-counts.test.ts src/bootstrap/openapi-document.test.ts
    echo "API OK"
    step web src/features/workflows src/app/shell/Notifications.test.tsx src/app/shell/frameIsLive.test.tsx
    echo "UNITS OK"
    step faults list-api.json
    step faults list-web.json
    echo "FAULTS OK"
    ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
