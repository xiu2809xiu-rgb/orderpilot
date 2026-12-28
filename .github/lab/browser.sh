#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  waits) npx playwright test tests/long-waits.spec.ts --workers=2 --retries=0 --repeat-each=3 --reporter=list ;;
  # With others beside them: their documents change meanwhile.
  others) npx playwright test tests/document-delete.spec.ts tests/order-from-po.spec.ts tests/document-upload.spec.ts --workers=2 --retries=0 --repeat-each=3 --reporter=list ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/long-waits.spec.ts --workers=2 --retries=0 --reporter=list || true; exit 0 ;;
esac
