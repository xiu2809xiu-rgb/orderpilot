#!/usr/bin/env bash
# #810: the next reason under a stage that says the first. Its faults, one at a time.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build
(cd apps/web && step npx vitest run src/features/directions/screens/order)
BAIL=1 node mutants-run.mjs list.json 1 1 | tee lab-out/result.txt
echo "FAULTS DONE"
