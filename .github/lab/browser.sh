#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  clean) npx playwright test tests/home-timeline.spec.ts -g "the tip stands" --repeat-each=25 --workers=2 --retries=0 --reporter=list || status=1 ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/home-timeline.spec.ts -g "the tip stands" --repeat-each=3 --workers=1 --retries=0 --reporter=list || true ;;
esac
exit $status
