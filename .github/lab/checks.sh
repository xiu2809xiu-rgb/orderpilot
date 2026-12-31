#!/usr/bin/env bash
# #705: lint, types and the script tests on the branch's head, after its last merge of main.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build && pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
case "$1" in
  lint) step prepared; step env NODE_OPTIONS=--max-old-space-size=6144 pnpm lint; step pnpm check:dashes; echo "LINT OK" ;;
  types) step prepared; step pnpm typecheck; step pnpm api:check; echo "TYPES OK" ;;
  moved)
    step prepared
    cd apps/web
    step npx vitest run src/app/shell/AppShell.takenOver.test.tsx src/app/gallery/gallery.test.tsx src/features/directions/screens/order src/app/shell/PaletteSearch.test.tsx src/app/SignInForm.twoStep.test.tsx src/app/signin --reporter=default
    echo "MOVED OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
