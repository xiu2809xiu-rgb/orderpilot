#!/usr/bin/env bash
# #235: small faults in the rules by which the Mock AI reads a question, and the thirteen elsewhere that no test noticed before.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
case "$1" in
  light-*) node light-faults.mjs list-light.json 4 "${1#light-}" 4 | tee lab-out/result.txt; date -u ;;
  rest) step prepared; BAIL=1 node mutants-run.mjs list-rest.json 1 1 | tee lab-out/result.txt; echo "FAULTS DONE" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
