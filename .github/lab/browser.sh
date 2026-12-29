#!/usr/bin/env bash
# The whole browser suite, as CI runs it (two workers, one retry), in four shares.
mkdir -p lab-out
cd apps/e2e
case "$1" in
  suite-*) npx playwright test --shard="${1#suite-}/4" --workers=2 --retries=1 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
