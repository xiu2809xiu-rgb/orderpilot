#!/usr/bin/env bash
# #705: the browser tests whose role changed, on the app as it is and on three broken builds.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
T=tests
case "$1" in
  moved)
    npx playwright test $T/document-form.spec.ts $T/list-anatomy.spec.ts $T/page-fills.spec.ts $T/page-rhythm.spec.ts $T/page-scroller.spec.ts $T/two-step.spec.ts $T/help-guide.spec.ts $T/governance.spec.ts --workers=2 --retries=0 --reporter=list ;;
  pictures)
    npx playwright test -c playwright.pictures.config.ts home --reporter=list ;;
  broken-words)
    npx playwright test $T/help-guide.spec.ts --workers=2 --retries=0 --reporter=list ;;
  broken-rules)
    npx playwright test $T/document-form.spec.ts $T/list-anatomy.spec.ts $T/page-rhythm.spec.ts $T/page-scroller.spec.ts $T/two-step.spec.ts --workers=2 --retries=0 --reporter=list ;;
  broken-fill)
    npx playwright test $T/page-fills.spec.ts -g "/audit" --workers=2 --retries=0 --reporter=list
    npx playwright test $T/help-guide.spec.ts -g "Management approver" --workers=1 --retries=0 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
