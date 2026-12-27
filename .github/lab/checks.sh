#!/usr/bin/env bash
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
if [ "$1" = static ]; then
  pnpm --filter @orderpilot/api db:generate > /dev/null
  status=0
  step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
  step pnpm typecheck
  step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/web/src apps/api/src apps/e2e scripts
  step pnpm exec prettier --check apps/web apps/api apps/e2e docs scripts infra
  step pnpm check:dashes
  exit $status
fi
cd apps/web
npx vitest run src/lib/presence.test.ts src/lib/useExpiryTimer.test.tsx src/app/shell/useScheduledRefresh.test.tsx
code=$?
# Broken on purpose: what fails is the result, not the exit code.
[ "$1" = fine ] && exit $code
exit 0
