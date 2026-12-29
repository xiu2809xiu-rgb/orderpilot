#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
npx playwright test tests/help-guide.spec.ts tests/help-answers.spec.ts --workers=2 --retries=0 --reporter=list
