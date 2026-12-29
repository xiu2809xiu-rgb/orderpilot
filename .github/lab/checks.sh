#!/usr/bin/env bash
# The faults of waits4 that no test had noticed, against the tests written for them.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
faults() { node mutants-run.mjs "mutants-$1.json" 1 1 | tee lab-out/result.txt; }
case "$1" in
  m1) step faults 1; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
