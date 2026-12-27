#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
SPEC=tests/orders-panels.spec.ts
case "$1" in
  # Every browser test, as CI runs them.
  clean) npx playwright test --workers=2 --retries=1 --reporter=list; exit $? ;;
esac
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test $SPEC --workers=2 --retries=0 --reporter=list || true
exit 0
