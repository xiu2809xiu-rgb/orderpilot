#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
web() { (cd apps/web && npx vitest run "$@"); }
case "$1" in
  static)
    pnpm --filter @orderpilot/api db:generate > /dev/null
    step pnpm typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/web/src apps/e2e
    step pnpm exec prettier --check apps/web apps/e2e docs CONTRIBUTING.md
    step pnpm check:dashes
    ;;
  web) step web src/features/directions/screens src/components src/i18n.test.ts ;;
  m*) node mutants-run.mjs mutants.json "${1#m}" 7 | tee lab-out/result.txt ;;
esac
exit $status
