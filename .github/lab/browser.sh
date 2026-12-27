#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  clean) npx playwright test tests/live-updates.spec.ts --repeat-each=6 --workers=2 --retries=0 --reporter=list || status=1 ;;
  alone) npx playwright test tests/live-updates.spec.ts --repeat-each=6 --workers=1 --retries=0 --reporter=list || status=1 ;;
  # Broken on purpose: what fails is the result, not the exit code. One worker,
  # because another test's change would tell a page that a break keeps quiet.
  *) npx playwright test tests/live-updates.spec.ts --repeat-each=2 --workers=1 --retries=0 --reporter=list || true ;;
esac
exit $status
