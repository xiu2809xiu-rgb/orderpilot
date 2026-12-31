#!/usr/bin/env bash
# 798: a NUL character in a request or in a file. The tests around it, the same tests on the old code, lint, types.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
files() { (cd apps/api && npx vitest run src/common src/modules/documents test/http/nul-character.test.ts test/http/documents-); }
requests() { (cd apps/api && npx vitest run src/common src/bootstrap src/modules/governance test/http/nul-character.test.ts test/http/governance-controls.test.ts test/http/errors.test.ts test/http/audit-viewer.test.ts test/http/orders-write.test.ts test/http/spark); }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  files) step prepared; step files; echo "FILES OK" ;;
  requests) step prepared; step requests; echo "REQUESTS OK" ;;
  old) step prepared; step git apply old.patch; (cd apps/api && npx vitest run src/common/common.test.ts src/modules/documents/reader/sheet-reader-process.test.ts src/modules/documents/reader/pdf-reader-process.test.ts test/http/nul-character.test.ts test/http/governance-controls.test.ts test/http/documents-reading.test.ts) || true; echo "OLD OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
