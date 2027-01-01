#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  pages-1)
    npx playwright test tests/sales-pilot.spec.ts tests/revised-po.spec.ts tests/short-stock-request.spec.ts tests/help-guide.spec.ts tests/help-answers.spec.ts tests/order-from-po.spec.ts --workers=2 --retries=0 --reporter=list ;;
  pages-2)
    npx playwright test tests/order-form.spec.ts tests/page-fills.spec.ts tests/order-steps.spec.ts tests/menu.spec.ts tests/page-frame.spec.ts tests/page-rhythm.spec.ts --workers=2 --retries=0 --reporter=list ;;
  pictures)
    npx playwright test -c playwright.pictures.config.ts pictures/revised-po.pictures.ts --workers=1 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
code=$?
echo "BROWSER $1: exit $code"
exit $code
