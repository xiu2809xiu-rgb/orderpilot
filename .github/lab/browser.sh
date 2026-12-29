#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
npx playwright test tests/help-answers.spec.ts tests/spark-documents.spec.ts --workers=2 --retries=0 --repeat-each=2 --reporter=list
