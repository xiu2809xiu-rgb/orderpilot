#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null; (cd apps/api && node scripts/prepare.mjs client); }
case "$1" in
  m*) node mutants-run.mjs mutants-web.json "${1#m}" 4 | tee lab-out/result.txt ;;
  server) prepared; node mutants-run.mjs mutants-api.json 1 1 | tee lab-out/result.txt ;;
esac
