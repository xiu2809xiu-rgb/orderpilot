#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
npx playwright test tests/saves.spec.ts --workers=2 --retries=0 --repeat-each=4 --reporter=list
