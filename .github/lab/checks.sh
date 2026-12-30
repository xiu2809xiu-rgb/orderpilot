#!/usr/bin/env bash
# #772 on a real Mac. GITHUB_ACTIONS is empty, so the tests think that they run on somebody's own machine.
set -o pipefail
mkdir -p lab-out
export GITHUB_ACTIONS="" CI=""
echo "$(sw_vers -productVersion) $(uname -m), $(bash --version | head -1)"
command -v flock || echo "no flock"
sed --version > /dev/null 2>&1 && echo "GNU sed" || echo "BSD sed"
build() { pnpm --filter @orderpilot/shared build && pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build; }
case "$1" in
  old) node --test --test-timeout=20000 scripts/deploy/server-scripts.test.mjs ;;
  scripts) node --test "scripts/**/*.test.mjs" ;;
  api) build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client && npx vitest run --project unit) ;;
  others) build && pnpm -r --if-present --filter '!@orderpilot/api' --filter '!@orderpilot/web' test ;;
  web-*) build && (cd apps/web && npx vitest run --shard="${1#web-}/2") ;;
  *) echo "no variant $1"; exit 1 ;;
esac
code=$?
echo "ENDED WITH $code"
exit $code
