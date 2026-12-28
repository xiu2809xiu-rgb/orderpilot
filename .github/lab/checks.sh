#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure. A list such as `a && b; echo OK` says OK
# after a failed `a`, whatever `set -e` says: menus1 to menus4 said so of a lint that had run out of memory.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
case "$1" in
  lint) step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; echo "LINT OK" ;;
  types) step pnpm typecheck; echo "TYPES OK" ;;
  build) step pnpm --filter @orderpilot/web build; step pnpm budget; echo "BUILD OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
