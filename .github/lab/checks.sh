#!/usr/bin/env bash
# #228, the page that enters a revised PO: types, lint, the shared tests and the whole web suite.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
packages() { pnpm --filter @orderpilot/shared build && pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build; }
case "$1" in
  types)
    step packages
    pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client)
    step pnpm format:check; step pnpm check:dashes
    step env NODE_OPTIONS=--max-old-space-size=8192 pnpm lint
    step pnpm typecheck; step pnpm --filter @orderpilot/shared test; step pnpm build; step pnpm budget
    echo "TYPES OK" ;;
  web-*) step packages; (cd apps/web && npx vitest run --shard="${1#web-}/2") || { echo "STEP FAILED: the web tests"; exit 1; }; echo "WEB OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
