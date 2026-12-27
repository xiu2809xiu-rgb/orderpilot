#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  clean) npx playwright test tests/document-type.spec.ts tests/document-fields-types.spec.ts tests/document-review.spec.ts tests/order-from-po.spec.ts tests/documents-page.spec.ts tests/document-delete.spec.ts --workers=2 --retries=0 --reporter=list || status=1 ;;
esac
exit $status
