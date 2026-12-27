#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
SPEC=tests/record-pages.spec.ts
case "$1" in
  # Four times over and with no second try, beside the other spec that uses the shared accessibility helper.
  spec) npx playwright test $SPEC tests/orders-panels.spec.ts --workers=2 --retries=0 --repeat-each=4 --reporter=list; exit $? ;;
esac
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test $SPEC --grep "accessibility rules" --workers=2 --retries=0 --reporter=list || true
exit 0
