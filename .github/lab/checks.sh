#!/usr/bin/env bash
set -e
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
pnpm --filter @orderpilot/api db:generate > /dev/null
(cd apps/api && node scripts/prepare.mjs client > /dev/null)
case "$1" in
  m*) node mutants-run.mjs mutants.json "${1#m}" 10 | tee lab-out/result.txt ;;
  s*) node mutants-run.mjs mutants-stores.json "${1#s}" 5 | tee lab-out/result.txt ;;
esac
