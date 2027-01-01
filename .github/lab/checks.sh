#!/usr/bin/env bash
# #155 part 2: the tests of the drafts on code with one deliberate fault at a time, the changed tests on the code
# before this branch, and the small faults of the changed lines in three shares.
set -eo pipefail
mkdir -p lab-out
BASE=8fe14b5d8d1c528f24aac8ade990c774f266e1f3
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
packages() { pnpm --filter @orderpilot/shared build && pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build; }
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
noticing() {
  local bad=0
  case "$1" in
    api) (cd apps/api && npx vitest run src/modules/sprs src/modules/master-data/item-to-buy-lookup.test.ts src/modules/master-data/master-data.service.test.ts test/database/spr-repository.test.ts test/database/spr-constraints.test.ts test/http/spr-drafts.test.ts test/http/sprs.test.ts) || bad=1 ;;
    live) (cd apps/api && npx vitest run src/live/live-tables.test.ts test/http/live.test.ts) || bad=1 ;;
    rights)
      (cd packages/shared && npx vitest run src/governance src/shared.test.ts) || bad=1
      (cd apps/api && npx vitest run src/modules/governance test/http/spr-drafts.test.ts test/http/governance-controls.test.ts test/http/governance-admin-notices.test.ts test/database/new-permissions.test.ts) || bad=1 ;;
    table) (cd apps/api && npx vitest run test/database/spr-constraints.test.ts) || bad=1 ;;
  esac
  return $bad
}
telling() { sed "s/\x1b\[[0-9;]*m//g" "lab-out/$1.txt" | grep -aE "^ *FAIL |^(AssertionError|Error|TypeError|SyntaxError|PrismaClient)|^ +(Tests|Test Files) " | cut -c1-250 | awk '!seen[$0]++' | head -16 || true; }
judge() { # name, set
  echo "=== BROKEN: $1"
  if noticing "$2" > "lab-out/$1.txt" 2>&1; then echo "=== $1: MISSED"; else echo "=== $1: noticed"; fi
  telling "$1"
}
psql_test() { docker compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d orderpilot_test' ; }
broken() {
  for set in api live rights; do
    if noticing "$set" > "lab-out/clean-$set.txt" 2>&1; then echo "=== CLEAN $set: passes"; else echo "=== CLEAN $set: FAILS"; fi
    telling "clean-$set"
  done
  for one in $(node breaks.mjs list "$1" 2); do
    node breaks.mjs make "$one" > /dev/null
    judge "$one" "$(node breaks.mjs set "$one")"
    git checkout -q -- apps packages
  done
}
table() {
  for one in $(node table.mjs list); do
    node table.mjs make "$one" | psql_test
    judge "$one" table
    # A row that the fault let in would stand in the way of the mend.
    echo 'TRUNCATE TABLE "Spr";' | psql_test
    node table.mjs mend "$one" | psql_test
  done
  if noticing table > lab-out/table-after.txt 2>&1; then echo "=== THE TABLE AS IT WAS: passes"; else echo "=== THE TABLE AS IT WAS: FAILS"; fi
}
old() {
  git fetch -q --depth=1 https://github.com/xiu2809xiu-rgb/orderpilot.git "$BASE"
  local where="apps/api/src apps/web/src packages/shared/src" tests='\.test\.tsx?$|TestKit|\.contract\.ts$'
  # shellcheck disable=SC2086
  git diff --name-only --diff-filter=A "$BASE" HEAD -- $where | grep -vE "$tests" | xargs rm -f
  # shellcheck disable=SC2086
  git diff --name-only --diff-filter=M "$BASE" HEAD -- $where | grep -vE "$tests" | xargs git checkout -q "$BASE" --
  for package in packages/shared apps/api apps/web; do
    local files
    files=$(git diff --name-only --diff-filter=M "$BASE" HEAD -- "$package" | grep -E '\.test\.tsx?$' | sed "s|^$package/||" | tr '\n' ' ')
    [ "$package" = apps/api ] && files="$files test/http/spr-drafts.test.ts"
    echo "=== OLD CODE of $package: $files"
    # shellcheck disable=SC2086
    (cd "$package" && npx vitest run $files) > "lab-out/old-$(basename "$package").txt" 2>&1 || true
    sed "s/\x1b\[[0-9;]*m//g" "lab-out/old-$(basename "$package").txt" | grep -aE "^ *FAIL |^(AssertionError|Error|TypeError|SyntaxError|TestingLibraryElementError)|^ +(Tests|Test Files) " | cut -c1-260 | awk '!seen[$0]++' | head -90 || true
  done
}
step packages; step prepared
case "$1" in
  broken-1) step broken 1; echo "BREAKS DONE" ;;
  broken-2) step broken 2; step table; step old; echo "BREAKS DONE" ;;
  small-*) BAIL=1 node mutants-run.mjs list.json "${1#small-}" 3 | tee lab-out/result.txt; echo "FAULTS DONE" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
