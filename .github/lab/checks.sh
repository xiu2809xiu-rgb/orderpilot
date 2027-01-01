#!/usr/bin/env bash
# #228, second part, with #827 in it: everything that CI's verify job runs, the whole web
# suite and the whole API suite with its stores, each in halves. The whole browser suite runs beside it (browser.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
packages() { pnpm --filter @orderpilot/shared build && pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build; }
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
web() { (cd apps/web && npx vitest run --shard="$1/2"); }
api() { (cd apps/api && npx vitest run --shard="$1/2"); }
# Every package but the two big ones, as CI's own "pnpm test" does.
rest() { pnpm -r --filter '!@orderpilot/api' --filter '!@orderpilot/web' --workspace-concurrency=1 --if-present run test; }
scripts() { node --test "scripts/**/*.test.mjs"; }
case "$1" in
  verify)
    step packages; step prepared
    step pnpm format:check; step pnpm check:dashes; step pnpm check:licence-key; step pnpm check:codeowners; step pnpm diagrams:check
    step env NODE_OPTIONS=--max-old-space-size=8192 pnpm lint
    step pnpm typecheck; step pnpm api:check; step pnpm build; step pnpm budget; step rest; step scripts
    echo "VERIFY OK" ;;
  web-*) step packages; step web "${1#web-}"; echo "WEB OK" ;;
  api-*) step packages; step prepared; step api "${1#api-}"; echo "API OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
