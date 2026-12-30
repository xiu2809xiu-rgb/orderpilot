#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
case "$1" in
  suite-*)
    cd apps/e2e
    npx playwright test --shard="${1#suite-}/3" --workers=2 --retries=0 --reporter=list ;;
  again)
    cd apps/e2e
    npx playwright test tests/axe-faults.spec.ts tests/document-fields-types.spec.ts tests/document-review.spec.ts tests/drafts.spec.ts tests/hold-to-confirm.spec.ts tests/home-timeline.spec.ts tests/long-waits.spec.ts tests/order-form.spec.ts tests/order-from-po.spec.ts tests/orders.spec.ts tests/page-scroller.spec.ts tests/signin-ground.spec.ts tests/spark-documents.spec.ts -g "in a list, on the first screen|room for a finger|down to the end of its list|a phone has to push along|a packing list is read after Support confirms its type|a PI is read after Support confirms its type|confirms and corrects the fields of their own PO|is changed, confirmed and sent to Mailpit once|needs no mouse, and Ctrl.Enter is only the first press|shows the task and its button first|shows in the dialog how much of it has left|the open dialog and the submitted page fit|Support makes an order from a confirmed PO|a document's words have room|Upload while the demo document loads|can be read all along their way|Support asks Spark about their upload" --repeat-each=3 --workers=2 --retries=0 --reporter=list ;;
  old-app)
    cd apps/e2e
    npx playwright test tests/axe-faults.spec.ts tests/orders.spec.ts tests/signin-ground.spec.ts tests/smoke.spec.ts --workers=2 --retries=0 --reporter=list ;;
  no-room|no-min)
    cd apps/e2e
    npx playwright test tests/axe-faults.spec.ts tests/home-timeline.spec.ts tests/orders.spec.ts -g "room for a finger|shows the task and its button first|in a strip|a part that folds away|a document's words have room" --workers=2 --retries=0 --reporter=list ;;
  needed-*)
    npm install --prefix "$RUNNER_TEMP/tsx" --no-audit --no-fund tsx@4.23.15 || exit 1
    cp lab-needed.txt needed2.mts
    export E2E_DIR="$PWD/apps/e2e/" SITE=http://localhost:8080 STEPS=all SHOW=40 WIDE=260
    node "$RUNNER_TEMP/tsx/node_modules/tsx/dist/cli.mjs" needed2.mts "${1#needed-}" 2>&1 | tee lab-out/needed.txt ;;
  *) echo "no variant $1"; exit 1 ;;
esac
