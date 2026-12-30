#!/usr/bin/env bash
# #705: the whole suites with the two roles moved, lint, types, and a deliberate break for each test that moved.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run --shard="$1/4"); }
web() { (cd apps/web && npx vitest run --shard="$1/3"); }
faults() { node mutants-run.mjs list.json "$1" 6 | tee lab-out/result.txt; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm --filter @orderpilot/shared test; echo "TYPES OK" ;;
  api-*) step prepared; step api "${1#api-}"; echo "API OK" ;;
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  faults-*) step prepared; step faults "${1#faults-}"; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
