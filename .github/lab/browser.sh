#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
if [ "$1" = fills ]; then
  npx playwright test tests/page-fills.spec.ts tests/order-documents.spec.ts --workers=2 --retries=0 --reporter=list
  exit $?
fi
npx playwright test tests/page-frame.spec.ts tests/page-rhythm.spec.ts tests/skeleton-shimmer.spec.ts tests/order-steps.spec.ts tests/orders-panels.spec.ts --workers=2 --retries=0 --reporter=list
