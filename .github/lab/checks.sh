#!/usr/bin/env bash
# #228, second part: one small fault at a time in the changed lines, and which of them a test notices.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
case "$1" in
  w*) BAIL=1 node mutants-run.mjs web.json "${1#w}" 7 | tee lab-out/result.txt ;;
  a*)
    pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client)
    BAIL=1 node mutants-run.mjs api.json "${1#a}" 2 | tee lab-out/result.txt ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
echo "FAULTS OK"
