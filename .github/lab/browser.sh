#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  # Every spec that makes its orders with the changed helpers.
  orders)
    npx playwright test tests/orders.spec.ts tests/hold-to-confirm.spec.ts tests/live-updates.spec.ts tests/long-waits.spec.ts tests/menu-counts.spec.ts tests/page-fills.spec.ts tests/saves.spec.ts tests/help-guide.spec.ts --workers=2 --retries=0 --reporter=list ;;
  again)
    npx playwright test tests/orders.spec.ts -g "short of stock until|waiting filter" --repeat-each=5 --workers=2 --retries=0 --reporter=list ;;
  old-app)
    npx playwright test tests/orders.spec.ts --workers=2 --retries=0 --reporter=list ;;
  pictures)
    cd ../..
    pnpm --filter @orderpilot/e2e pictures pictures/short-stock.pictures.ts ;;
  *) echo "no variant $1"; exit 1 ;;
esac
