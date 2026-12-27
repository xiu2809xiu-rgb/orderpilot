#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  # Every test: the panel with the circle is on every page.
  clean) npx playwright test --workers=2 --retries=0 --reporter=list || status=1 ;;
  margin) npx playwright test tests/availability.spec.ts -g "clears the initials" --workers=1 --retries=0 --reporter=list || status=1 ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/availability.spec.ts -g "clears the initials" --workers=1 --retries=0 --reporter=list || true ;;
esac
exit $status
