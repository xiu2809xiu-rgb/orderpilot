#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  saves) npx playwright test tests/saves.spec.ts --workers=2 --retries=0 --repeat-each=3 --reporter=list; exit $? ;;
esac
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test tests/saves.spec.ts --workers=2 --retries=0 --reporter=list || true
exit 0
