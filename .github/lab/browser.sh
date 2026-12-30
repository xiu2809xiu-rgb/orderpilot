#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
case "$1" in
  suite-*)
    cd apps/e2e
    npx playwright test --shard="${1#suite-}/3" --workers=2 --retries=0 --reporter=list ;;
  old-app)
    cd apps/e2e
    npx playwright test tests/axe-faults.spec.ts tests/orders.spec.ts tests/signin-ground.spec.ts tests/smoke.spec.ts --workers=2 --retries=0 --reporter=list ;;
  pictures)
    pnpm --filter @orderpilot/e2e pictures pictures/words.pictures.ts ;;
  needed-*)
    npm install --prefix "$RUNNER_TEMP/tsx" --no-audit --no-fund tsx@4.23.15 || exit 1
    export E2E_DIR="$PWD/apps/e2e/" SITE=http://localhost:8080 STEPS=all SHOW=40 WIDE=260
    node "$RUNNER_TEMP/tsx/node_modules/tsx/dist/cli.mjs" needed2.mts "${1#needed-}" 2>&1 | tee lab-out/needed.txt ;;
  *) echo "no variant $1"; exit 1 ;;
esac
