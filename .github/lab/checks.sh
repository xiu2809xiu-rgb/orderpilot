#!/usr/bin/env bash
# #810: the head of an order says a thing once. The whole web suite on the last code.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
case "$1" in
  static)
    BAIL=1 node mutants-run.mjs list.json 1 1 | tee lab-out/result.txt
    step rm -f mutants-run.mjs list.json app-old.patch
    step prepared
    step pnpm check:dashes
    step pnpm typecheck
    step pnpm api:check
    step pnpm build
    step pnpm budget
    echo "TYPES OK"
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint
    echo "LINT OK" ;;
  web-1|web-2) step prepared; (cd apps/web && step npx vitest run --shard="${1#web-}/2"); echo "WEB OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
