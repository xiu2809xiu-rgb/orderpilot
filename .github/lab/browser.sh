#!/usr/bin/env bash
# #828, after its reader: the browser tests of every page that keeps a typed draft, and the new one six times more.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
npx playwright test tests/order-form.spec.ts tests/other-tab.spec.ts tests/order-from-po.spec.ts tests/saves.spec.ts --workers=2 --retries=0 --reporter=list; a=$?
npx playwright test tests/order-form.spec.ts -g "left before it was saved" --repeat-each=6 --workers=2 --retries=0 --reporter=list; b=$?
echo "THE TESTS: exit $a, six times more: exit $b"; exit $((a + b))
