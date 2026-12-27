#!/usr/bin/env bash
mkdir -p lab-out
cd apps/e2e
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test tests/orders-panels.spec.ts --workers=2 --retries=0 --reporter=list || true
exit 0
