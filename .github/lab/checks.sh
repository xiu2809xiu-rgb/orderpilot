#!/usr/bin/env bash
set -e
mkdir -p lab-out
pnpm --filter @orderpilot/shared build
pnpm --filter @orderpilot/synthetic-data build
pnpm --filter @orderpilot/api db:generate
status=0
step() { echo "== $*"; "$@" || { echo "STEP FAILED: $*"; status=1; }; }
api() { (cd apps/api && node scripts/prepare.mjs client && npx vitest run "$@"); }
case "$1" in
  unit)
    step api --project unit
    step pnpm --filter @orderpilot/shared test
    step node --test scripts/deploy/*.test.mjs scripts/*.test.mjs
    step node scripts/deploy/check-deploy-files.mjs
    ;;
  static)
    step pnpm typecheck
    step env NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint --max-warnings 0 apps/api/src apps/api/test packages/shared/src scripts
    step pnpm exec prettier --check apps/api packages/shared docs scripts infra docker-compose.yml
    step pnpm check:dashes
    step pnpm api:check
    step node scripts/check-diagrams.mjs
    ;;
  int1) step api --project integration --shard=1/4 ;;
  int2) step api --project integration --shard=2/4 ;;
  int3) step api --project integration --shard=3/4 ;;
  int4) step api --project integration --shard=4/4 ;;
  m*) (cd apps/api && node scripts/prepare.mjs client > /dev/null); node mutants-run.mjs mutants.json "${1#m}" 1 | tee lab-out/result.txt ;;
  # Broken on purpose: what fails is the result, not the exit code.
  twiceaudit) (api --project integration test/http/profile-pictures-review.test.ts) || true ;;
  norelease) node --test scripts/deploy/server-scripts.test.mjs || true ;;
  bothjobs) node scripts/deploy/check-deploy-files.mjs || true; node --test scripts/deploy/check-deploy-files.test.mjs || true ;;
  http) step api --project integration test/http/site-use.test.ts test/database/sleeping-database.test.ts test/http/worker.test.ts ;;
  *) (api --project integration test/http/site-use.test.ts) || true ;;
esac
exit $status
