#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
pnpm --filter @orderpilot/api db:generate > /dev/null
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
prepared() { (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
case "$1" in
  static)
    step pnpm --filter @orderpilot/api typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/api/src/modules/workflows apps/api/test/http/workflow-pi-thread.test.ts
    step pnpm exec prettier --check apps/api/src/modules/workflows apps/api/test/http
    step pnpm api:check
    [ "$status" = 0 ] && echo "STATIC OK"
    ;;
  api)
    prepared
    step api --project integration test/http/workflow test/http/order test/http/draft test/http/tracker
    step api --project unit src/modules/workflows src/modules/orders
    [ "$status" = 0 ] && echo "API OK"
    ;;
  breaks)
    prepared
    for one in before outside always; do
      node break.mjs "$one"
      echo "=== BROKEN: $one"
      api --project integration test/http/workflow-pi-thread.test.ts || echo "=== $one: noticed"
      git checkout -- apps/api/src
    done
    echo "BREAKS DONE"
    ;;
esac
exit $status
