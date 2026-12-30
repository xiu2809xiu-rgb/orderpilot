#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure (see lab/menus5/checks.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
web() { (cd apps/web && npx vitest run "$@"); }
shared() { (cd packages/shared && npx vitest run "$@"); }
lint() { (cd apps/api && npx eslint --max-warnings 0 eval/spark src/modules/spark src/modules/ai test/http/spark-questions.test.ts test/http/ai-limit.test.ts) && (cd packages/shared && npx eslint --max-warnings 0 src/help src/ai.ts src/ai.test.ts); }
faults() { BAIL=1 node mutants-run.mjs "$1" "$2" "$3" | tee lab-out/result.txt; }
case "$1" in
  api)
    step prepared
    step shared src/help src/ai.test.ts
    step api test/http/spark test/http/ai eval src/modules/spark src/modules/ai src/config --reporter=verbose
    step web src/app/pages/settings/AiPanel.test.tsx src/app/pages/settings/help
    echo "API OK"
    ;;
  types)
    step prepared
    step lint
    step pnpm typecheck
    step pnpm check:dashes
    step pnpm api:check
    echo "TYPES OK"
    ;;
  breaks) step prepared; step node breaks.mjs; echo "BREAKS OK" ;;
  command)
    step prepared
    step pnpm --filter @orderpilot/api build
    step pnpm db:migrate
    step pnpm db:seed
    step node command-run.mjs
    echo "COMMAND OK"
    ;;
  unit-*) step prepared; step faults list-unit.json "${1#unit-}" 2; echo "FAULTS OK" ;;
  http-*) step prepared; step faults list-http.json "${1#http-}" 2; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
