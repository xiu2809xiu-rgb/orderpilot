#!/usr/bin/env bash
# The last small round of the fades: what fades2 left unnoticed, against wider lists of tests.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
faults() { BAIL=1 node mutants-run.mjs "mutants-$1.json" 1 1 | tee lab-out/result.txt; }
case "$1" in
  lint) step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; echo "LINT OK" ;;
  types) step pnpm typecheck; echo "TYPES OK" ;;
  m1) step faults 1; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
