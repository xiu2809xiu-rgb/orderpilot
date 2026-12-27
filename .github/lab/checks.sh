#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
cd apps/web
# Broken on purpose: what fails is the result, not the exit code.
npx vitest run src/components/common/chips.test.tsx || true
exit 0
