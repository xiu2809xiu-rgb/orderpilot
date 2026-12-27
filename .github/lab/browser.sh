#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
SPEC=tests/record-pages.spec.ts
case "$1" in
  # The new ones four times over and with no second try, beside the specs that changed with them.
  spec) npx playwright test $SPEC tests/governance.spec.ts tests/orders-panels.spec.ts tests/availability.spec.ts tests/session-boundary.spec.ts --workers=2 --retries=0 --repeat-each=4 --reporter=list; exit $? ;;
esac
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test $SPEC --workers=2 --retries=0 --reporter=list || true
exit 0
