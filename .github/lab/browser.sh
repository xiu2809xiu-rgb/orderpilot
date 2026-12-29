#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  jumps-*) npx playwright test tests/jumps.spec.ts --shard="${1#jumps-}/6" --workers=2 --retries=0 --reporter=list || true ;;
  fills) npx playwright test tests/page-fills.spec.ts --repeat-each=2 --workers=2 --retries=0 --reporter=list || true ;;
esac
exit 0
