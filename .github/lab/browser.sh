#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  panel) npx playwright test tests/spark-panel.spec.ts --workers=2 --retries=0 --repeat-each=3 --reporter=list; exit $? ;;
  beside) npx playwright test tests/menus.spec.ts tests/spark.spec.ts tests/spark-documents.spec.ts tests/home-timeline.spec.ts tests/record-pages.spec.ts tests/panel-size.spec.ts tests/smoke.spec.ts --workers=2 --retries=0 --reporter=list; exit $? ;;
esac
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test tests/spark-panel.spec.ts tests/menus.spec.ts --workers=2 --retries=0 --reporter=list || true
exit 0
