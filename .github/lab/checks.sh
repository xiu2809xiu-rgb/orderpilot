#!/usr/bin/env bash
# #810 after its two readers: the head of the page, the rule lines and the chips. Nothing of the API changed since viewer3.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
web() { (cd apps/web && npx vitest run --shard="$1/2"); }
clean() { rm -f mutants-run.mjs list.json app-old.patch; }
case "$1" in
  static)
    step clean
    step prepared
    step pnpm check:dashes
    step pnpm typecheck
    step pnpm api:check
    echo "TYPES OK"
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint
    echo "LINT OK" ;;
  web-*) step prepared; step web "${1#web-}"; echo "WEB OK" ;;
  rest) step prepared; step pnpm build; step pnpm budget; echo "REST OK" ;;
  faults-*) BAIL=1 node mutants-run.mjs list.json "${1#faults-}" 2 | tee lab-out/result.txt; echo "FAULTS DONE" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
