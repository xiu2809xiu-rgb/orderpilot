#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure (see lab/menus5/checks.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
units() { cd apps/web && npx vitest run --maxWorkers 3 --shard="$1/3" | tee ../../lab-out/units.txt; }
case "$1" in
  units-*) step units "${1#units-}"; echo "UNITS OK" ;;
  # Broken on purpose: what fails is the result, not the exit code.
  gone) (cd apps/web && npx vitest run src/features/directions/screens/upload/UploadReading.test.tsx --maxWorkers 2 || echo "SEEN FAILING") ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
