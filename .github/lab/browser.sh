#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
case "$1" in
  walk) npx playwright test tests/help-guide.spec.ts --workers=2 --retries=0 --reporter=list ;;
  around) npx playwright test tests/spark.spec.ts tests/spark-panel.spec.ts tests/settings.spec.ts tests/panel-size.spec.ts tests/menu.spec.ts tests/smoke.spec.ts --workers=2 --retries=0 --reporter=list ;;
esac
