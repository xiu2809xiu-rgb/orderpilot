#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  specs)
    npx playwright test tests/help-guide.spec.ts tests/help-answers.spec.ts tests/short-stock-request.spec.ts tests/drafts.spec.ts --workers=2 --retries=0 --reporter=list; first=$?
    npx playwright test tests/help-guide.spec.ts --grep "Support" --workers=1 --retries=0 --reporter=list; again=$?
    echo "all $first, the walk once more $again"; [ "$first" = 0 ] && [ "$again" = 0 ] ;;
  *) echo "no variant $1"; exit 1 ;;
esac
