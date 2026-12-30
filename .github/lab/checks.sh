#!/usr/bin/env bash
# The parts of the verify job that this branch can change, side by side (see lab/packages1).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
web() { (cd apps/web && npx vitest run --shard="$1/3"); }
changed() { (cd apps/web && npx vitest run src/app/shell/HintTip.test.tsx src/app/shell/PaletteDemo.test.tsx src/app/shell/PaletteSearch.test.tsx src/features/directions/screens/order/OrderPage.files.test.tsx src/features/directions/screens/order/OrderPage.status.test.tsx src/components/common/ScrollRegion.contrast.test.ts src/components/common/Term.test.tsx src/components/common/pieces.test.tsx src/components/common/states.align.test.ts src/components/parts/parts.test.tsx src/features/directions/screens/order/OrderPage.checks.test.tsx src/features/directions/screens/order/SubmittedNotice.test.tsx src/styles/pinnedCells.test.ts src/styles/tokens.test.ts); }
others() { pnpm -r --if-present --filter '!@orderpilot/api' --filter '!@orderpilot/web' test; }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; step pnpm diagrams:check; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  web-*) step web "${1#web-}"; echo "WEB OK" ;;
  rest) step prepared; step node --test "scripts/**/*.test.mjs"; step others; step pnpm build; step pnpm budget; echo "REST OK" ;;
  old-web) step changed; echo "NOTHING NOTICED THE OLD APP" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
