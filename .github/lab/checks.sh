#!/usr/bin/env bash
# #231, pull request 1, the last points. "faults-*": small faults in every changed line, one at a time. "units-old": the changed tests, then the same on the sources of before, where the new ones are meant to fail.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
step pnpm --filter @orderpilot/shared build
prepared() { pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build; }
U=src/features/directions/screens/upload
units() { (cd apps/web && npx vitest run $U/pdf/PaperViewer.room.test.tsx $U/pdf/PaperViewer.test.tsx $U/pdf/PageRail.test.tsx $U/pdf/useSmallDrawing.test.tsx $U/pdf/pdf.css.test.ts $U/FieldsFound.waits.test.tsx --reporter=verbose); }
case "$1" in
  faults-*) step prepared; node mutants-run.mjs list.json "${1#faults-}" 4 | tee lab-out/result.txt; echo "FAULTS DONE" ;;
  units-old)
    step prepared
    step units; echo "THE NEW CODE: exit $?"
    step git apply --whitespace=nowarn units-old.patch
    git status --short
    units || echo "THE OLD CODE: failed, as it should" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
