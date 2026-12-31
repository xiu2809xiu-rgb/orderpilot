#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  drafts)
    npx playwright test tests/drafts.spec.ts --repeat-each=3 --workers=2 --retries=0 --reporter=list ;;
  pictures)
    npx playwright test -c playwright.pictures.config.ts drafts --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
