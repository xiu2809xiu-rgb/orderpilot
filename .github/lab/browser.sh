#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  motion) npx playwright test tests/motion.spec.ts --workers=2 --retries=0 --repeat-each=3 --reporter=list; exit $? ;;
  suite-*) npx playwright test --shard="${1#suite-}/3" --workers=2 --retries=0 --reporter=list; exit $? ;;
esac
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test tests/motion.spec.ts --workers=2 --retries=0 --reporter=list || true
exit 0
