#!/usr/bin/env bash
# #737: every step of the function that runs axe is taken out, one at a time, on made-up pages.
set -o pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build || exit 1
(cd apps/e2e && npx playwright install --with-deps chromium) || exit 1
node lab-breaks.mjs "${1#breaks-}/4" 2>&1 | tee lab-out/breaks.txt
