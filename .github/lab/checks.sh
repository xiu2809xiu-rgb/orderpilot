#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure (see lab/menus5/checks.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
units() { cd apps/web && npx vitest run --maxWorkers 3 --shard="$1/3" | tee ../../lab-out/units.txt; }
api() { (cd apps/api && npx vitest run "$@"); }
faults() { BAIL=1 node mutants-run.mjs "$1" "$2" "$3" | tee lab-out/result.txt; }
case "$1" in
  lint) step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; echo "LINT OK" ;;
  types) step pnpm typecheck; step prepared; step pnpm api:check; echo "TYPES OK" ;;
  units-*) step units "${1#units-}"; echo "UNITS OK" ;;
  api-0) step prepared; step api --project unit; step pnpm --filter @orderpilot/shared test; echo "API OK" ;;
  api-*) step prepared; step api --project integration --shard="${1#api-}/3"; echo "API OK" ;;
  scripts)
    step node --test "scripts/**/*.test.mjs"
    step node scripts/deploy/check-deploy-files.mjs
    node node-run.mjs list-node.json 1 1 | tee lab-out/result.txt
    echo "SCRIPTS OK"
    ;;
  shell-*) node node-run.mjs shell.json "${1#shell-}" 2 | tee lab-out/result.txt; echo "SHELL DONE" ;;
  faults-api-*) step prepared; step faults list-api.json "${1#faults-api-}" 2; echo "FAULTS OK" ;;
  faults-web) step faults list-web.json 1 1; echo "FAULTS OK" ;;
  breaks)
    step prepared
    for one in cascade sealed numbers lock table seeded; do
      node break.mjs "$one"
      echo "=== BROKEN: $one"
      api test/http/demo-reset.test.ts src/database/demo-reset || echo "=== $one: noticed"
      git checkout -- apps/api/src
    done
    echo "BREAKS DONE"
    ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
