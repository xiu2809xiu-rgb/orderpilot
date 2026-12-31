#!/usr/bin/env bash
# 798: a NUL character in a request. The tests, the same tests on the old code, lint, types, and small faults.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
tests() { (cd apps/api && npx vitest run src/common src/bootstrap test/http/nul-character.test.ts test/http/governance-controls.test.ts test/http/errors.test.ts test/http/audit-viewer.test.ts test/http/orders-write.test.ts test/http/documents-list.test.ts); }
faults() { node mutants-run.mjs list.json 1 1 | tee lab-out/result.txt; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  tests) step prepared; step tests; echo "TESTS OK" ;;
  old) step prepared; step git apply old.patch; (cd apps/api && npx vitest run src/common/common.test.ts test/http/nul-character.test.ts test/http/governance-controls.test.ts) || true; echo "OLD OK" ;;
  faults) step prepared; step faults; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
