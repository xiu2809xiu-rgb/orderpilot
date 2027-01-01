#!/usr/bin/env bash
# #228, second part: the page of a revised PO and the sales pilot four times over, every page that
# keeps a typed draft once, and the pictures.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  flows)
    npx playwright test tests/revised-po.spec.ts tests/sales-pilot.spec.ts --repeat-each=4 --workers=2 --retries=0 --reporter=list; a=$?
    npx playwright test tests/order-form.spec.ts tests/other-tab.spec.ts tests/order-from-po.spec.ts tests/saves.spec.ts tests/page-fills.spec.ts tests/help-guide.spec.ts tests/orders.spec.ts --workers=2 --retries=0 --reporter=list; b=$?
    echo "REVISED PO AND PILOT, FOUR TIMES: exit $a. THE PAGES AROUND: exit $b"; exit $((a + b)) ;;
  pictures)
    npx playwright test -c playwright.pictures.config.ts pictures/revised-po.pictures.ts --workers=1 --reporter=list; c=$?
    echo "PICTURES: exit $c"; exit $c ;;
  *) echo "no variant $1"; exit 1 ;;
esac
