#!/usr/bin/env bash
# #228: three small faults of revise4 that the unit tests cannot see, each with the HTTP test that should.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client)
BAIL=1 node mutants-run.mjs list.json 1 1 | tee lab-out/result.txt; echo "FAULTS DONE"
