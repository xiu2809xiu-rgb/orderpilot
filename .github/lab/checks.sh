#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
faults() { BAIL=1 node mutants-run.mjs mutants.json 1 1 | tee lab-out/result.txt; }
case "$1" in
  faults) step prepared; step faults; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
