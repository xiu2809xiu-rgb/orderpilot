#!/usr/bin/env bash
# #829: the page check waits for ever for a page that is drawn. Which transition does it see?
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  *-all) npx playwright test --workers=2 --retries=0 --reporter=list 2>&1 | tee ../../lab-out/all.txt ;;
  *) npx playwright test tests/stock-cover.spec.ts -g "on a phone" --workers=2 --retries=0 --repeat-each=16 --reporter=list 2>&1 | tee ../../lab-out/repeat.txt ;;
esac
