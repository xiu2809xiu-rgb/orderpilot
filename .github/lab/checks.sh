#!/usr/bin/env bash
# #155 part 2, after round sprapi2: the faults that no test noticed there, each with the tests that were written or
# named for it since, and every small fault that was missed, judged by the HTTP tests, the API document and the types.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
date -u
packages() { pnpm --filter @orderpilot/shared build && pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build; }
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
noticing() { (cd apps/api && npx vitest run src/modules/sprs test/database/spr-repository.test.ts test/http/spr-drafts.test.ts test/http/sprs.test.ts); }
telling() { sed "s/\x1b\[[0-9;]*m//g" "lab-out/$1.txt" | grep -aE "^ *FAIL |^(AssertionError|Error|TypeError|SyntaxError|PrismaClient)|^ +(Tests|Test Files) " | cut -c1-250 | awk '!seen[$0]++' | head -16 || true; }
broken() {
  if noticing > lab-out/clean.txt 2>&1; then echo "=== CLEAN: passes"; else echo "=== CLEAN: FAILS"; fi
  telling clean
  for one in $(node breaks.mjs list 1 1); do
    node breaks.mjs make "$one" > /dev/null
    echo "=== BROKEN: $one"
    if noticing > "lab-out/$one.txt" 2>&1; then echo "=== $one: MISSED"; else echo "=== $one: noticed"; fi
    telling "$one"
    git checkout -q -- apps packages
  done
}
types() {
  for home in packages/shared apps/api apps/web; do
    echo "=== TYPES of $home"
    node --max-old-space-size=6000 refused.mjs . "$home" types.json
  done
  # And what the types cannot know: the linter's answer about a promise that nobody waits for.
  sed -i 's/      await this.repository.insert({/      this.repository.insert({/' apps/api/src/modules/sprs/spr-drafts.service.ts
  if NODE_OPTIONS=--max-old-space-size=6000 npx eslint apps/api/src/modules/sprs/spr-drafts.service.ts > lab-out/lint.txt 2>&1; then echo "=== a promise nobody waits for: MISSED"; else echo "=== a promise nobody waits for: the linter refuses it"; fi
  grep -E "error|promise" lab-out/lint.txt | head -5 || true
  git checkout -q -- apps
}
step packages; step prepared
case "$1" in
  broken) step broken; echo "BREAKS DONE" ;;
  missed-*) BAIL=1 node mutants-run.mjs list.json "${1#missed-}" 3 | tee lab-out/result.txt; echo "FAULTS DONE" ;;
  types)
    (cd apps/api && npx vitest run test/http/lab-probe.test.ts --reporter=verbose) 2>&1 | grep -E "PROBE|passed|failed|Error" || true
    rm apps/api/test/http/lab-probe.test.ts
    step types; echo "TYPES DONE" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
