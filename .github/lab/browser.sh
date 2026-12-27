#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
# Every test: the list parts and the order's steps are used on several pages.
npx playwright test --workers=2 --retries=0 --reporter=list || status=1
exit $status
