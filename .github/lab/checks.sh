#!/usr/bin/env bash
# #633, second step: the whole API suite with a database, the packages, this branch's tests on the reader of before, and small faults in what changed.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run --shard="$1/4"); }
others() { pnpm -r --if-present --filter '!@orderpilot/api' --filter '!@orderpilot/web' test; }
readers() { (cd apps/api && npx vitest run src/modules/documents/domain/extraction/pi-rule-reader.test.ts src/modules/documents/domain/extraction/pi-extraction.test.ts src/modules/documents/domain/extraction/priced-field-checks.test.ts src/modules/documents/domain/extraction/invoice-rule-reader.test.ts src/modules/documents/document-fields-reader.test.ts test/http/documents-payee.test.ts); }
faults() { BAIL=1 node mutants-run.mjs list.json "$1" 3 | tee lab-out/result.txt; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; step pnpm diagrams:check; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  api-*) step prepared; step api "${1#api-}"; echo "API OK" ;;
  rest) step prepared; step node --test "scripts/**/*.test.mjs"; step others; step pnpm build; step pnpm budget; echo "REST OK" ;;
  old-api) step prepared; step readers; echo "NOTHING NOTICED THE OLD READER" ;;
  faults-*) step prepared; step faults "${1#faults-}"; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
