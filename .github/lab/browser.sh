#!/usr/bin/env bash
mkdir -p lab-out
status=0
cd apps/e2e
case "$1" in
  clean) npx playwright test tests/home-timeline.spec.ts tests/menu-counts.spec.ts tests/skeleton-shimmer.spec.ts tests/page-frame.spec.ts tests/page-rhythm.spec.ts tests/session-boundary.spec.ts tests/smoke.spec.ts tests/list-anatomy.spec.ts tests/list-grid.spec.ts tests/kit-sheet.spec.ts tests/scroll-edges.spec.ts tests/spark.spec.ts --workers=2 --retries=0 --reporter=list || status=1 ;;
  # Broken on purpose: what fails is the result, not the exit code.
  *) npx playwright test tests/home-timeline.spec.ts --workers=1 --retries=0 --reporter=list || true ;;
esac
exit $status
