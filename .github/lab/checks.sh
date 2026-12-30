#!/usr/bin/env bash
# #705: the sweep of a picture review, with the test that looks at it again, and the type check of the three files.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
one() { (cd apps/api && npx vitest run --project integration test/http/profile-pictures-review.test.ts); }
faults() { node mutants-run.mjs list.json 1 1 | tee lab-out/result.txt; }
case "$1" in
  sweep) step prepared; step one; step faults; echo "SWEEP OK" ;;
  types) step prepared; step pnpm typecheck; echo "TYPES OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
