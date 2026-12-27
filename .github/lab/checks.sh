#!/usr/bin/env bash
set -e
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
pnpm --filter @orderpilot/api db:generate > /dev/null
(cd apps/api && node scripts/prepare.mjs client > /dev/null)
node mutants-run.mjs mutants.json "${1#s}" 12 | tee lab-out/result.txt
