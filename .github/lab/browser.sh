#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e
case "$1" in
  new)
    npx playwright test tests/menu.spec.ts tests/orders.spec.ts -g "the search window|a document's words have room" --repeat-each=3 --workers=2 --retries=0 --reporter=list ;;
  before|old-app)
    npx playwright test tests/menu.spec.ts tests/orders.spec.ts -g "the search window|a document's words have room" --workers=2 --retries=0 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
