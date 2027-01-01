#!/usr/bin/env bash
# #828. "new": the browser tests of every page that keeps a typed draft. "old-app": the new test on the form of before, where it is meant to fail.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  new)
    npx playwright test tests/order-form.spec.ts tests/other-tab.spec.ts tests/order-from-po.spec.ts tests/saves.spec.ts --workers=2 --retries=0 --reporter=list; a=$?
    npx playwright test tests/order-form.spec.ts -g "left before it was saved" --repeat-each=6 --workers=2 --retries=0 --reporter=list; b=$?
    echo "THE TESTS: exit $a, six times more: exit $b"; exit $((a + b)) ;;
  old-app)
    npx playwright test tests/order-form.spec.ts -g "left before it was saved" --retries=0 --reporter=list; echo "THE OLD FORM: exit $?"; exit 0 ;;
  *) echo "no variant $1"; exit 1 ;;
esac
