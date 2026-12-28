#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
npx playwright test --shard="${1#suite-}/4" --workers=2 --retries=0 --reporter=list
