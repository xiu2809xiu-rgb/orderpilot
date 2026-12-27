#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
pnpm --filter @orderpilot/api db:generate > /dev/null
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
prepared() { (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
web() { (cd apps/web && npx vitest run "$@"); }
case "$1" in
  static)
    step pnpm typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/api/src apps/api/test apps/web/src apps/e2e packages/shared/src
    step pnpm exec prettier --check apps/api apps/web apps/e2e packages/shared docs
    step pnpm check:dashes
    ;;
  api)
    prepared
    step api --project integration test/http/documents-payee.test.ts test/http/governance-first-sight.test.ts
    step api --project unit src/modules/documents src/modules/governance src/modules/master-data
    ;;
  web) step web src/features/directions/screens/upload ;;
  build)
    step pnpm api:check
    step node scripts/check-diagrams.mjs
    step pnpm --filter @orderpilot/web build
    (cd apps/web && node scripts/check-bundle-budget.mjs) || { echo "STEP FAILED: budget"; status=1; }
    ;;
  ga*) prepared; node mutants-run.mjs again-api.json "${1#ga}" 2 | tee lab-out/result.txt ;;
  gr) prepared; node mutants-run.mjs again-reader.json 1 1 | tee lab-out/result.txt ;;
  gw) node mutants-run.mjs again-web.json 1 1 | tee lab-out/result.txt ;;
esac
exit $status
