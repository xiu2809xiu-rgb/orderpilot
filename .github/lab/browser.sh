#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  suite-*)
    npx playwright test --shard="${1#suite-}/3" --workers=2 --retries=0 --reporter=list ;;
  # Two tabs with two people, and what else goes by who is signed in, three times over.
  tabs)
    npx playwright test tests/other-tab.spec.ts tests/session-boundary.spec.ts tests/live-updates.spec.ts --repeat-each=3 --workers=2 --retries=0 --reporter=list ;;
  old-app)
    npx playwright test tests/other-tab.spec.ts tests/session-boundary.spec.ts --workers=2 --retries=0 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
