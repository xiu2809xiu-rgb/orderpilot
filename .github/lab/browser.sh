#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  specs)
    npx playwright test tests/short-stock-request.spec.ts tests/drafts.spec.ts --repeat-each=3 --workers=2 --retries=0 --reporter=list; first=$?
    npx playwright test tests/help-guide.spec.ts tests/help-answers.spec.ts --workers=2 --retries=0 --reporter=list; guide=$?
    echo "the messages $first, the guide $guide"; [ "$first" = 0 ] && [ "$guide" = 0 ] ;;
  *) echo "no variant $1"; exit 1 ;;
esac
