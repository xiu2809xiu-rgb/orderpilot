#!/usr/bin/env bash
# #228, second part, on the mended form kit of #828: CI's verify job, the whole web suite in
# halves, and every small fault in the changed lines of the web with the tests that stand behind it.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
packages() { pnpm --filter @orderpilot/shared build && pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build; }
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
web() { (cd apps/web && npx vitest run --shard="$1/2"); }
rest() { pnpm -r --filter '!@orderpilot/api' --filter '!@orderpilot/web' --workspace-concurrency=1 --if-present run test; }
scripts() { node --test "scripts/**/*.test.mjs"; }
case "$1" in
  verify)
    mkdir -p /tmp/away && mv lab-in /tmp/away/
    step packages; step prepared
    step pnpm format:check; step pnpm check:dashes; step pnpm check:licence-key; step pnpm check:codeowners; step pnpm diagrams:check
    step env NODE_OPTIONS=--max-old-space-size=8192 pnpm lint
    step pnpm typecheck; step pnpm api:check; step pnpm build; step pnpm budget; step rest; step scripts
    echo "VERIFY OK" ;;
  web-*) step packages; step web "${1#web-}"; echo "WEB OK" ;;
  w*) step packages; cp lab-in/mutants-run.mjs lab-in/web.json . ; BAIL=1 node mutants-run.mjs web.json "${1#w}" 7 | tee lab-out/result.txt; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
