#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  # What a page does by itself is in all of these.
  clean) npx playwright test tests/live-updates.spec.ts tests/menu-counts.spec.ts tests/session-hiccup.spec.ts tests/session-boundary.spec.ts tests/smoke.spec.ts tests/availability.spec.ts tests/documents-page.spec.ts tests/page-frame.spec.ts --workers=2 --retries=0 --reporter=list || status=1 ;;
  rest) npx playwright test tests/live-updates.spec.ts -g "nobody uses" --repeat-each=8 --workers=2 --retries=0 --reporter=list || status=1 ;;
  touch) npx playwright test tests/quiet-touch.spec.ts --repeat-each=5 --workers=2 --retries=0 --reporter=list || status=1 ;;
  tap) npx playwright test tests/quiet-touch.spec.ts --repeat-each=3 --workers=2 --retries=0 --reporter=list || true ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/live-updates.spec.ts --repeat-each=2 --workers=1 --retries=0 --reporter=list || true ;;
esac
exit $status
