#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  suite-*)
    npx playwright test --shard="${1#suite-}/3" --workers=2 --retries=0 --reporter=list ;;
  pictures)
    npx playwright test -c playwright.pictures.config.ts pictures/revised-po.pictures.ts --workers=1 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
code=$?
echo "BROWSER $1: exit $code"
exit $code
