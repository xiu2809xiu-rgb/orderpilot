#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
case "$1" in
  static) pnpm lint && pnpm typecheck; echo "STATIC OK" ;;
esac
