#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  roles) npx playwright test tests/governance.spec.ts --workers=2 --retries=0 --repeat-each=2 --reporter=list ;;
  # The other specs that sign in with a password now, or look at the matrix.
  others) npx playwright test tests/menus.spec.ts tests/hold-to-confirm.spec.ts tests/two-step.spec.ts tests/scroll-edges.spec.ts tests/settings.spec.ts tests/smoke.spec.ts --workers=2 --retries=0 --reporter=list ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/governance.spec.ts --workers=2 --retries=0 --reporter=list || true; exit 0 ;;
esac
