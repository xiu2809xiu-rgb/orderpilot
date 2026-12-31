#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
if [ "$1" = pages ]; then
  npx playwright test tests/orders.spec.ts tests/orders-panels.spec.ts tests/order-attachments.spec.ts tests/order-from-po.spec.ts tests/audit-packs.spec.ts tests/document-form.spec.ts tests/page-fills.spec.ts tests/spark.spec.ts tests/help-guide.spec.ts tests/smoke.spec.ts --workers=2 --retries=0 --reporter=list
  exit $?
fi
npx playwright test tests/order-documents.spec.ts --workers=2 --retries=0 --reporter=list; code=$?
echo "THE SPEC ON $1: exit $code"
npx playwright test -c playwright.pictures.config.ts pictures/order-papers.pictures.ts --reporter=list || exit 1
# On the app of main the spec is meant to fail.
[ "$1" = old-app ] || exit $code
