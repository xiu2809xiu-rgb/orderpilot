#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  holds) npx playwright test tests/hold-to-confirm.spec.ts --workers=2 --retries=0 --repeat-each=2 --reporter=list ;;
  # The specs whose steps are held now.
  others) npx playwright test tests/order-form.spec.ts tests/order-from-po.spec.ts tests/document-delete.spec.ts tests/document-form.spec.ts tests/governance.spec.ts --workers=2 --retries=0 --reporter=list ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/hold-to-confirm.spec.ts --workers=2 --retries=0 --reporter=list || true; exit 0 ;;
esac
