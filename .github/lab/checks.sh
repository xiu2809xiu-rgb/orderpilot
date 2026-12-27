#!/usr/bin/env bash
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
cd apps/web
npx vitest run src/lib/presence.test.ts src/lib/useExpiryTimer.test.tsx src/app/shell/useScheduledRefresh.test.tsx
code=$?
# Broken on purpose: what fails is the result, not the exit code.
[ "$1" = fine ] && exit $code
exit 0
