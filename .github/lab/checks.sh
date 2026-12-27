#!/usr/bin/env bash
set -e
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
pnpm --filter @orderpilot/api db:generate > /dev/null
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
web() { (cd apps/web && npx vitest run "$@"); }
case "$1" in
  static)
    step pnpm typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/web/src apps/api/src apps/e2e scripts
    step pnpm exec prettier --check apps/web apps/api apps/e2e docs scripts infra
    step pnpm check:dashes
    ;;
  build)
    step pnpm api:check
    step node scripts/check-diagrams.mjs
    step pnpm --filter @orderpilot/web build
    (cd apps/web && node scripts/check-bundle-budget.mjs) || { echo "STEP FAILED: budget"; status=1; }
    ;;
  m*) node mutants-run.mjs mutants.json "${1#m}" 2 | tee lab-out/result.txt ;;
  # Broken on purpose: what fails is the result, not the exit code.
  longest) (cd apps/api && npx vitest run --project unit src/events) || true ;;
  *) (web src/lib src/app/shell src/app/pages/settings) || true ;;
esac
exit $status
