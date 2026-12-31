#!/usr/bin/env bash
# Every test of main on a later day: which of them fail only because of the date?
set -eo pipefail
mkdir -p lab-out
# Moves this machine's clock to a later day at 10:00 in Singapore, and back at the end. The containers share it.
move() {
  sudo timedatectl set-ntp false 2>/dev/null || true
  sudo systemctl stop chrony chronyd systemd-timesyncd 2>/dev/null || true
  real=$(date +%s); up=$(cut -d. -f1 /proc/uptime)
  sudo date -s "2027-${1:0:2}-${1:2:2} 10:00:00 +0800"
  trap back EXIT
}
back() { local now; now=$(cut -d. -f1 /proc/uptime); sudo date -s "@$((real + now - up))" > /dev/null; echo "clock back at $(date -u)"; }
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
day=${1##*-}
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
part=$(echo "$1" | cut -d- -f2)
case "$1" in
  api-*) step prepared; move "$day"; date; (cd apps/api && npx vitest run --shard="$part/3") && echo "API OK" ;;
  web-*) move "$day"; date; (cd apps/web && npx vitest run --shard="$part/2") && echo "WEB OK" ;;
  rest-*) move "$day"; date; bad=0; for p in shared synthetic-data synthetic-documents mock-business-central mock-template; do pnpm --filter "@orderpilot/$p" test || { echo "PACKAGE FAILED $p"; bad=1; }; done; node --test "scripts/**/*.test.mjs" || { echo "SCRIPTS FAILED"; bad=1; }; [ "$bad" = 0 ] && echo "REST OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
