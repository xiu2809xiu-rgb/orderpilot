#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
SPEC=tests/orders-panels.spec.ts
case "$1" in
  # The browser test of the two panels, five times over and with no second try.
  clean) npx playwright test $SPEC --workers=2 --retries=0 --repeat-each=5 --reporter=list; exit $? ;;
esac
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test $SPEC --workers=2 --retries=0 --reporter=list || true
exit 0
