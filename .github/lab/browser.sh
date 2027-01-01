#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
cd apps/e2e || exit 1
SPECS="tests/order-documents.spec.ts"
[ "$1" = new-app ] && SPECS="$SPECS tests/page-fills.spec.ts tests/orders-panels.spec.ts"
npx playwright test $SPECS --workers=2 --retries=0 --reporter=list; code=$?
echo "THE SPEC ON $1: exit $code"
npx playwright test -c playwright.pictures.config.ts pictures/order-papers.pictures.ts --reporter=list || exit 1
# On the app of main the spec is meant to fail.
[ "$1" = old-app ] || exit $code
