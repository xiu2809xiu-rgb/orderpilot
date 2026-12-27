#!/usr/bin/env bash
set -eo pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build > /dev/null
pnpm --filter @orderpilot/synthetic-data build > /dev/null
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null; (cd apps/api && node scripts/prepare.mjs client); }
web() { (cd apps/web && npx vitest run "$@"); }
api() { (cd apps/api && npx vitest run "$@"); }
case "$1" in
  static)
    pnpm --filter @orderpilot/api db:generate > /dev/null
    step pnpm typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/api/src apps/api/test apps/web/src apps/e2e packages/shared/src packages/synthetic-data/src
    step pnpm exec prettier --check apps/api apps/web apps/e2e packages docs CONTRIBUTING.md
    step pnpm check:dashes
    step pnpm --filter @orderpilot/shared --filter @orderpilot/synthetic-data --filter @orderpilot/synthetic-documents --filter @orderpilot/mock-business-central test
    ;;
  web*) step web --shard="${1#web}/3" ;;
  api*) prepared; step api --shard="${1#api}/2" ;;
  build)
    pnpm --filter @orderpilot/api db:generate > /dev/null
    step pnpm api:check
    step node scripts/check-diagrams.mjs
    ;;
  m*) node mutants-run.mjs mutants-web.json "${1#m}" 4 | tee lab-out/result.txt ;;
  server) prepared; node mutants-run.mjs mutants-api.json 1 1 | tee lab-out/result.txt ;;
esac
exit $status
