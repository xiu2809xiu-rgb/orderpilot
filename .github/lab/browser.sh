#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  # As it is: every browser test, because the tabs, the chips and the column list are on other pages too.
  clean) npx playwright test --workers=2 --retries=1 --reporter=list; exit $? ;;
  # What axe leaves open in the two panels once the edges of the scrolling regions are gone.
  axe) npx playwright test tests/orders-panels.spec.ts -g "accessibility rules" --workers=1 --retries=0 --reporter=list; exit $? ;;
esac
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test tests/orders-panels.spec.ts --workers=2 --retries=0 --reporter=list || true
exit 0
