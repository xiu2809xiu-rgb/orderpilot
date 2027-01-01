#!/usr/bin/env bash
set -o pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
REPO=https://github.com/xiu2809xiu-rgb/orderpilot.git
# main as it was merged into the branch: the app without #822.
MAIN=fda60004fb255a5a21ebaaaf8b586aab2313ad48
CADDY=caddy:2.11-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
tree() { git fetch -q --depth 1 "$REPO" "$2" && git worktree add -q --detach "$RUNNER_TEMP/$1" FETCH_HEAD && git -C "$RUNNER_TEMP/$1" log -1 --format="$1 is %h %s"; }
here() { git worktree add -q --detach "$RUNNER_TEMP/$1" HEAD && git -C "$RUNNER_TEMP/$1" log -1 --format="$1 begins as %h %s"; }
image() { docker buildx build --load -q -t "orderpilot/web:$1" -f apps/web/Dockerfile "$RUNNER_TEMP/$1"; }
up() { docker run -d --name "web-$1" --network orderpilot_default "${@:2}" "orderpilot/web:$1" > /dev/null; }
ready() {
  for _ in $(seq 1 60); do curl -skf -o /dev/null "$1/healthz" && { echo "$1 answers"; return 0; }; sleep 1; done
  docker logs front 2>/dev/null; return 1
}
front() {
  step docker run -d --name front --network orderpilot_default -p 8441:8441 -p 8442:8442 -p 8443:8443 -v "$PWD/lab-caddyfile:/etc/caddy/Caddyfile:ro" "$CADDY"
  for at in "$@"; do step ready "$at"; done
}
TWO='{"before":"https://localhost:8442","now":"https://localhost:8443"}'
THREE='{"before":"https://localhost:8442","now":"https://localhost:8443","menus":"https://localhost:8441"}'
WHEN=200,600,1000,1400,1800,2200,6000
case "$1" in
  press-k)
    step tree before "$MAIN"; step image before; step up before
    front https://localhost:8442 https://localhost:8443
    cd apps/e2e || exit 1
    step env ONLY="Control K" RUNS=7 AFTER=$WHEN BUILDS="$TWO" node press.mjs
    echo "PRESS OK" ;;
  press-menu|press-phone)
    step tree before "$MAIN"; step image before; step up before
    step here menus; step node lab-menus.mjs "$RUNNER_TEMP/menus"; step image menus; step up menus
    front https://localhost:8441 https://localhost:8442 https://localhost:8443
    cd apps/e2e || exit 1
    if [ "$1" = press-menu ]; then only="nothing|the account menu"; else only="the phone's menu"; fi
    step env ONLY="$only" RUNS=7 PLAIN=11 AFTER=$WHEN BUILDS="$THREE" node press.mjs
    echo "PRESS OK" ;;
  presses)
    (cd apps/e2e && npx playwright test tests/presses.spec.ts --workers=1 --retries=0 --reporter=list) > lab-out/presses.txt 2>&1
    echo "exit $?"
    sed 's/\x1b\[[0-9;]*m//g' lab-out/presses.txt | grep -E "^PRESSES|✓|✘|passed|failed|Error:|Timeout" | head -80 ;;
  *) echo "no variant $1"; exit 1 ;;
esac
