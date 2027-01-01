#!/usr/bin/env bash
# #155 part 2: the browser test of a stored draft, on three apps with one fault each. It has to fail on all three.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  broken-*) npx playwright test tests/sprs.spec.ts -g "a stored draft stands in the list" --workers=1 --retries=0 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
