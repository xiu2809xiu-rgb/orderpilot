#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  suite-*)
    npx playwright test --shard="${1#suite-}/3" --workers=2 --retries=0 --reporter=list ;;
  # What a colleague does reaches the page, three times over.
  live)
    npx playwright test tests/live-updates.spec.ts tests/menu-counts.spec.ts --repeat-each=3 --workers=2 --retries=0 --reporter=list ;;
  old-app)
    npx playwright test tests/live-updates.spec.ts tests/menu-counts.spec.ts --workers=2 --retries=0 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
