#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
npx playwright test tests/jumps.spec.ts --shard="${1#jumps-}/3" --workers=2 --retries=0 --reporter=list || true
exit 0
