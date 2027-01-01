#!/usr/bin/env bash
# #155 part 2: the browser test of a stored draft where the open list is not told (it has to fail there), the same
# three times on the app as it is, and the pictures of the drafts.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  broken-live) npx playwright test tests/sprs.spec.ts -g "a stored draft stands in the list" --workers=1 --retries=0 --reporter=list ;;
  drafts) npx playwright test tests/sprs.spec.ts -g "a stored draft stands in the list" --workers=2 --retries=0 --repeat-each=6 --reporter=list ;;
  pictures) npx playwright test -c playwright.pictures.config.ts pictures/spr-drafts.pictures.ts --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
