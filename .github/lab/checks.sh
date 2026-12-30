#!/usr/bin/env bash
# The web's tests with the wait for React's effects; and the whole suite on an overloaded machine, with and without it.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
web() { (cd apps/web && npx vitest run --shard="$1/3" "${@:2}"); }
# Six loops that never rest, on a machine of four processors.
overload() { for _ in 1 2 3 4 5 6; do (while :; do :; done) & done; trap 'kill $(jobs -p) 2>/dev/null || true' EXIT; }
case "$1" in
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  busy-*) overload; step web "${1#busy-}"; echo "BUSY OK" ;;
  old-*) cp setup-old.txt apps/web/src/test/setup.ts; overload; step web "${1#old-}" --exclude src/test/effects-first.test.tsx; echo "OLD OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
