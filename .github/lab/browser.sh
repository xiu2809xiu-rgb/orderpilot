#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
npx playwright test tests/zz-bell.spec.ts --workers=1 --retries=0 --reporter=list
two=$?
echo "bell $two"
[ "$two" = 0 ]
