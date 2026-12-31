#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  specs)
    npx playwright test tests/short-stock-request.spec.ts --repeat-each=3 --workers=2 --retries=0 --reporter=list; new=$?
    npx playwright test tests/drafts.spec.ts tests/help-guide.spec.ts tests/help-answers.spec.ts tests/hold-to-confirm.spec.ts tests/saves.spec.ts tests/order-steps.spec.ts tests/home-timeline.spec.ts tests/orders.spec.ts tests/orders-panels.spec.ts tests/governance.spec.ts tests/list-anatomy.spec.ts tests/live-updates.spec.ts tests/menu-counts.spec.ts tests/order-form.spec.ts tests/other-tab.spec.ts tests/page-fills.spec.ts tests/smoke.spec.ts --workers=2 --retries=0 --reporter=list; rest=$?
    echo "new spec $new, the others $rest"; [ "$new" = 0 ] && [ "$rest" = 0 ] ;;
  broken-*)
    npx playwright test tests/short-stock-request.spec.ts --workers=1 --retries=0 --reporter=list ;;
  pictures)
    npx playwright test -c playwright.pictures.config.ts pictures/revised-po.pictures.ts pictures/drafts.pictures.ts --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
