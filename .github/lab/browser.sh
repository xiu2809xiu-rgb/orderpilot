#!/usr/bin/env bash
# #705: the audit page's row of tools, on a build where the page has an Export button of its own.
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
case "$1" in
  broken-tools)
    npx playwright test tests/list-anatomy.spec.ts -g "Audit" --workers=2 --retries=0 --reporter=list ;;
  *) echo "no variant $1"; exit 1 ;;
esac
