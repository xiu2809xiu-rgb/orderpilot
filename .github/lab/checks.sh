#!/usr/bin/env bash
# #705: the four of Spark's questions that moved, each seen failing, and lint and types on the head.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  spark)
    step prepared
    step node breaks.mjs
    echo "SPARK OK" ;;
  web)
    step prepared
    cd apps/web
    step npx vitest run src/app --reporter=default
    echo "WEB OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
