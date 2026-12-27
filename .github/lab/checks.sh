#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
case "$1" in
  static) pnpm lint && pnpm typecheck; echo "STATIC OK" ;;
  units) cd apps/web && npx vitest run --maxWorkers 3 | tee ../../lab-out/units.txt ;;
  m1) node mutants-run.mjs mutants-web.json 1 3 | tee lab-out/result.txt ;;
  m2) node mutants-run.mjs mutants-web.json 2 3 | tee lab-out/result.txt ;;
  m3) node mutants-run.mjs mutants-web.json 3 3 | tee lab-out/result.txt ;;
esac
