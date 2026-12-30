#!/usr/bin/env bash
# #719: the web's own tests, lint, types, the first load, this branch's tests on the sources of before, and small faults in what changed.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
web() { (cd apps/web && npx vitest run --shard="$1/3"); }
changed() { (cd apps/web && npx vitest run src/lib/live src/lib/query.test.ts src/lib/useCountInStep.test.tsx src/lib/useListCount.test.tsx src/lib/deferred.test.ts src/lib/useMyPicture.test.tsx src/app/shell/frameIsLive.test.tsx src/app/shell/liveByTheClock.test.tsx src/features/workflows/WorkflowsPage.test.tsx src/features/directions/screens/home/HomeOrder.test.tsx src/app/pages/settings/PictureEditor.busy.test.tsx); }
faults() { BAIL=1 node mutants-run.mjs list.json "$1" 4 | tee lab-out/result.txt; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; step pnpm diagrams:check; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  rest) step prepared; step pnpm build; step pnpm budget; echo "REST OK" ;;
  old-web) step changed; echo "NOTHING NOTICED THE OLD SOURCES" ;;
  faults-*) step faults "${1#faults-}"; echo "FAULTS OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
