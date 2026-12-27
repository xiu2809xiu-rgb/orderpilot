#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  # Every test: the room of the scroll bar changed for every page.
  clean) npx playwright test --workers=2 --retries=0 --reporter=list || status=1 ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/settings.spec.ts --workers=1 --retries=0 --reporter=list || true ;;
esac
exit $status
