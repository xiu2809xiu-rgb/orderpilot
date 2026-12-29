#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
npx playwright test tests/smoke.spec.ts -g "Management" --workers=1 --retries=0 --reporter=list
one=$?
npx playwright test tests/zz-bell.spec.ts --workers=1 --retries=0 --reporter=list
two=$?
echo "smoke $one, bell $two"
[ "$one" = 0 ] && [ "$two" = 0 ]
