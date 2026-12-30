#!/usr/bin/env bash
# #710: the whole API suite with a database, the packages, this branch's tests on the code of before, and small faults in what changed.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run --shard="$1/4"); }
others() { pnpm -r --if-present --filter '!@orderpilot/api' --filter '!@orderpilot/web' test; }
drafts() { (cd apps/api && npx vitest run test/http/drafts-customer-words.test.ts test/http/drafts-ai.test.ts); }
faults() { BAIL=1 node mutants-run.mjs list.json "$1" 2 | tee lab-out/result.txt; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  api-*) step prepared; step api "${1#api-}"; echo "API OK" ;;
  rest) step prepared; step others; step pnpm build; step pnpm budget; echo "REST OK" ;;
  old-api) step prepared; step drafts; echo "NOTHING NOTICED THE OLD WORDS" ;;
  faults-*) step prepared; step node gen.cjs "$PWD" HEAD plan.json list.json; cp list.json lab-out/list.json; step faults "${1#faults-}"; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
