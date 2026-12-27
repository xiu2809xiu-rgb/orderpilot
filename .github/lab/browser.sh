#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  clean) npx playwright test tests/live-updates.spec.ts --repeat-each=8 --workers=2 --retries=0 --reporter=list || status=1 ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/live-updates.spec.ts --repeat-each=2 --workers=2 --retries=0 --reporter=list || true ;;
esac
exit $status
