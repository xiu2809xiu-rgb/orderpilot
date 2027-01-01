#!/usr/bin/env bash
# #812: the live demo gets a test inbox of its own. A release with real images, the tests, and faults on purpose.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
if [ "$1" = rehearsal ]; then bash rehearsal.sh; exit $?; fi
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
case "$1" in
  scripts)
    step node --test "scripts/**/*.test.mjs"
    step node scripts/deploy/check-deploy-files.mjs
    node node-run.mjs shell.json 1 1 | tee lab-out/shell.txt
    echo "SCRIPTS OK" ;;
  api)
    step prepared
    (cd apps/api && step npx vitest run src/config src/modules/mail src/modules/drafts test/http/drafts --reporter=verbose)
    node mutants-run.mjs api.json 1 1 | tee lab-out/api.txt
    echo "API OK" ;;
  static)
    step rm -f rehearsal.sh lab-sender.mjs lab-flood.js node-run.mjs mutants-run.mjs shell.json api.json
    step prepared
    step pnpm check:dashes
    step pnpm typecheck
    step pnpm api:check
    echo "TYPES OK"
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint
    echo "LINT OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
