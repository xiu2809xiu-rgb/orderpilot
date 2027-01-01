#!/usr/bin/env bash
# #228, the words that an independent reader found wrong, and the tests written for them.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
case "$1" in
  http)
    step prepared
    (cd apps/api && npx vitest run src/modules/drafts test/http/drafts) || { echo "STEP FAILED: drafts"; exit 1; }
    BAIL=1 node mutants-run.mjs list.json 1 1 | tee lab-out/result.txt
    echo "HTTP OK" ;;
  lint)
    step rm -f mutants-run.mjs list.json; step prepared
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; step pnpm typecheck; step pnpm api:check
    echo "LINT OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
