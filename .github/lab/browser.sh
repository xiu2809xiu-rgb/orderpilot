#!/usr/bin/env bash
# #828, a second time: the whole web folder as it was before the mend, its tests too, and the new browser test on it. It is meant to fail.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
npx playwright test tests/order-form.spec.ts -g "left before it was saved" --repeat-each=2 --workers=1 --retries=0 --reporter=list; echo "THE OLD FORM: exit $?"; exit 0
