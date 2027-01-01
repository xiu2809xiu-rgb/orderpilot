#!/usr/bin/env bash
# #829: the page check no longer waits for what changed in a closed fold. The test that was red in CI six times, one
# after the other, because one of its neighbours enters an order; the helper's own test, and again with the helper of
# before (it has to fail there); and the whole suite in CI's order, which holds every test that uses the page check.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  cover) npx playwright test tests/stock-cover.spec.ts --workers=1 --retries=0 --repeat-each=6 --reporter=list ;;
  page-check) npx playwright test tests/page-check.spec.ts --workers=2 --retries=0 --repeat-each=3 --reporter=list ;;
  old-helper) npx playwright test tests/page-check.spec.ts --workers=2 --retries=0 --reporter=list ;;
  all) npx playwright test --workers=2 --retries=0 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
