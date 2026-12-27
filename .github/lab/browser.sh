#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
npx playwright test tests/home-timeline.spec.ts tests/menu-counts.spec.ts tests/menu.spec.ts tests/page-frame.spec.ts tests/page-rhythm.spec.ts tests/skeleton-shimmer.spec.ts tests/list-anatomy.spec.ts tests/smoke.spec.ts --workers=2 --retries=0 --reporter=list || status=1
exit $status
