#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  jumps-*) npx playwright test tests/jumps.spec.ts --shard="${1#jumps-}/3" --workers=2 --retries=0 --reporter=list || true ;;
  suite-*) mv tests/jumps.spec.ts ../../lab-out/; npx playwright test --shard="${1#suite-}/4" --workers=2 --retries=0 --reporter=list || true ;;
esac
exit 0
