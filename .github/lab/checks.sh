#!/usr/bin/env bash
# #228, fourth round of the first pull request: the tests written after the third, and every small fault of the whole
# change on its final code, with the deliberate breaks of the new rules.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
clean() { rm -f mutants-run.mjs list.json first.patch; }
case "$1" in
  http) step prepared; for n in 1 2 3; do echo "=== round $n"; (cd apps/api && npx vitest run test/http/drafts test/http/workflows.test.ts) || { echo "STEP FAILED: round $n"; exit 1; }; done; echo "HTTP OK" ;;
  lint) step clean; step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; step pnpm typecheck; echo "LINT OK" ;;
  faults-*) step prepared; BAIL=1 node mutants-run.mjs list.json "${1#faults-}" 7 | tee lab-out/result.txt; echo "FAULTS DONE" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
