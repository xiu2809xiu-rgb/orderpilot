#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  # The new test, and every spec that stores its files with the shared steps.
  new)
    npx playwright test tests/vendor-bank-details.spec.ts tests/document-fields-types.spec.ts tests/page-fills.spec.ts tests/help-guide.spec.ts --workers=2 --retries=0 --reporter=list ;;
  # One worker, because every turn is about the same vendor.
  again)
    npx playwright test tests/vendor-bank-details.spec.ts --repeat-each=4 --workers=1 --retries=0 --reporter=list ;;
  old-app)
    npx playwright test tests/vendor-bank-details.spec.ts --workers=1 --retries=0 --reporter=list ;;
  pictures)
    npx playwright test -c playwright.pictures.config.ts payee --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
