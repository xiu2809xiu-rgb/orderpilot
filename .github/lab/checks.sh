#!/usr/bin/env bash
# #228 with #814 in it: what the order's head says when both have a word to say.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
case "$1" in
  web)
    (cd apps/web && npx vitest run src/features/directions src/features/drafts src/features/workflows src/features/orders src/app) || { echo "STEP FAILED: the web tests"; exit 1; }
    BAIL=1 node mutants-run.mjs list.json 1 1 | tee lab-out/result.txt
    echo "WEB OK" ;;
  lint)
    step rm -f mutants-run.mjs list.json
    pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client)
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; step pnpm typecheck; step pnpm api:check; step pnpm build; step pnpm budget
    echo "LINT OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
