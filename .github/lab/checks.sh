#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure (see lab/menus5/checks.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
units() { cd apps/web && npx vitest run --maxWorkers 3 --shard="$1/3" | tee ../../lab-out/units.txt; }
# Stops at the first test that notices a change: which others would is not asked.
faults() { BAIL=1 node mutants-run.mjs "mutants-$1.json" 1 1 | tee lab-out/result.txt; }
case "$1" in
  lint) step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; echo "LINT OK" ;;
  types) step pnpm typecheck; echo "TYPES OK" ;;
  build) step pnpm --filter @orderpilot/web build; step pnpm budget; echo "BUILD OK" ;;
  units-*) step units "${1#units-}"; echo "UNITS OK" ;;
  m[0-9]*) step faults "${1#m}"; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
