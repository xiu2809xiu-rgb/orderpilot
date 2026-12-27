#!/usr/bin/env bash
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
pnpm --filter @orderpilot/api db:generate > /dev/null
(cd apps/api && node scripts/prepare.mjs client > /dev/null)
# Broken on purpose: what fails is the result, not the exit code.
case "$1" in
  oldwait) (cd apps/web && npx vitest run src/lib/live/live-connection.test.ts) || true ;;
  bytes) (cd apps/api && npx vitest run --project unit src/live/live-stream.test.ts) || true ;;
  gap) (cd apps/api && npx vitest run --project integration test/http/orders.test.ts test/http/live.test.ts) || true ;;
esac
