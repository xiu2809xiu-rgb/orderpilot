#!/usr/bin/env bash
cd apps/e2e
# Broken on purpose: what fails is the result, not the exit code.
npx playwright test tests/availability.spec.ts -g "clears the initials" --workers=1 --retries=0 --reporter=list || true
