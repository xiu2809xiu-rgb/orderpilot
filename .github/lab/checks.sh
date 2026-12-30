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
faults() { BAIL=1 node mutants-run.mjs "$1" "$2" "$3" | tee lab-out/result.txt; }
case "$1" in
  library) step prepared; step api test/http/zz-spark-library.test.ts; echo "LIBRARY OK" ;;
  judge-*) step prepared; step faults list-judge.json "${1#judge-}" 2; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
