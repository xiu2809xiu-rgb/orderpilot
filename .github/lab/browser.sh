#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
SPEC=tests/orders-panels.spec.ts
case "$1" in
  # As it is, twice over, so that a test that only sometimes passes shows.
  clean) npx playwright test $SPEC --repeat-each=3 --workers=2 --retries=0 --reporter=list; exit $? ;;
  # Broken on purpose: what fails is the result, not the exit code.
  d1) npx playwright test $SPEC --workers=2 --retries=0 --reporter=list || true ;;
  *) npx playwright test $SPEC -g "accessibility rules" --workers=2 --retries=0 --reporter=list || true ;;
esac
exit 0
