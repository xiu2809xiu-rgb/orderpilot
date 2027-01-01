#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
npx playwright test tests/short-stock-request.spec.ts tests/drafts.spec.ts tests/order-documents.spec.ts tests/page-fills.spec.ts tests/orders-panels.spec.ts tests/order-steps.spec.ts --workers=2 --retries=0 --reporter=list; code=$?
echo "THE PAGES: exit $code"
exit $code
