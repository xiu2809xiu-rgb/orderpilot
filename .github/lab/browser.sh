#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  waits) npx playwright test tests/long-waits.spec.ts --workers=2 --retries=0 --repeat-each=3 --reporter=list ;;
  others) npx playwright test tests/document-*.spec.ts tests/documents-page.spec.ts tests/order-from-po.spec.ts tests/order-attachments.spec.ts tests/page-scroller.spec.ts tests/list-anatomy.spec.ts tests/list-grid.spec.ts tests/spark-documents.spec.ts tests/orders.spec.ts tests/saves.spec.ts --workers=2 --retries=0 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
