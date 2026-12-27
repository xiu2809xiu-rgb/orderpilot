#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  live)
    npx playwright test tests/live-updates.spec.ts tests/menu-counts.spec.ts --repeat-each=5 --workers=2 --retries=0 --reporter=list || status=1
    ;;
  half-a) npx playwright test --shard=1/2 --workers=2 --retries=1 --reporter=list || status=1 ;;
  half-b) npx playwright test --shard=2/2 --workers=2 --retries=1 --reporter=list || status=1 ;;
esac
exit $status
