#!/usr/bin/env bash
# 230 step 2: the near search by the operators, its speed and its plans.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
documents() { (cd apps/api && npx vitest run test/http/documents-search.test.ts test/http/documents-list.test.ts test/http/documents-filing.test.ts test/http/live.test.ts test/database/document-filing.test.ts test/database/document-filing-service.test.ts test/database/document-close.test.ts); }
measure() { (cd apps/api && npx vitest run test/database/zz-cabinet-measure.test.ts --testTimeout 1200000 --hookTimeout 1200000); }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  documents) step prepared; step documents; echo "DOCUMENTS OK" ;;
  measure) cp zz-cabinet-measure.txt apps/api/test/database/zz-cabinet-measure.test.ts; step prepared; step measure; cat apps/api/lab-measure.txt | tee lab-out/measure.txt; echo "MEASURE OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
