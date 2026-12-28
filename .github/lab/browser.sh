#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  panel) npx playwright test tests/spark-panel.spec.ts --workers=2 --retries=0 --reporter=list; exit $? ;;
  beside) npx playwright test tests/menus.spec.ts tests/spark.spec.ts tests/spark-documents.spec.ts tests/page-frame.spec.ts tests/page-scroller.spec.ts --workers=2 --retries=0 --reporter=list; exit $? ;;
esac
exit 1
