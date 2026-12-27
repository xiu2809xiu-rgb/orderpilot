#!/usr/bin/env bash
set -e
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
pnpm --filter @orderpilot/api db:generate > /dev/null
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
prepared() { (cd apps/api && node scripts/prepare.mjs client); }
case "$1" in
  static)
    step pnpm typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/api/src apps/api/test apps/web/src apps/e2e packages/shared/src
    step pnpm exec prettier --check apps/api apps/web apps/e2e packages/shared docs
    step pnpm check:dashes
    ;;
  ba) prepared; node mutants-run.mjs breaks-api.json 1 1 | tee lab-out/result.txt ;;
  bf) prepared; node mutants-run.mjs breaks-fast.json 1 1 | tee lab-out/result.txt ;;
  m*) prepared; node mutants-run.mjs mutants.json "${1#m}" 5 | tee lab-out/result.txt ;;
  s*) prepared; node mutants-run.mjs service.json "${1#s}" 3 | tee lab-out/result.txt ;;
  w*) node mutants-run.mjs web.json "${1#w}" 5 | tee lab-out/result.txt ;;
esac
exit $status
