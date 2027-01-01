#!/usr/bin/env bash
# #828: the whole web suite with the mended form kit, in halves.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
cd apps/web && step npx vitest run --shard="${1#web-}/2"
echo "WEB OK"
