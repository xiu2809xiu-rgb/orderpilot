#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  holds) npx playwright test tests/hold-to-confirm.spec.ts --workers=2 --retries=0 --repeat-each=2 --reporter=list ;;
  suite-*) npx playwright test --shard="${1#suite-}/4" --workers=2 --retries=0 --reporter=list || true; exit 0 ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/hold-to-confirm.spec.ts --workers=2 --retries=0 --reporter=list || true; exit 0 ;;
esac
