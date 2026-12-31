#!/usr/bin/env bash
# The test of record numbers on every day from 10 to 31 January 2027, as it was and as it is now.
set -o pipefail
mkdir -p lab-out
pnpm --filter @orderpilot/shared build && pnpm --filter @orderpilot/synthetic-data build && pnpm --filter @orderpilot/synthetic-documents build || exit 1
pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client) || exit 1
sudo timedatectl set-ntp false 2>/dev/null || true
sudo systemctl stop chrony chronyd systemd-timesyncd 2>/dev/null || true
real=$(date +%s); up=$(cut -d. -f1 /proc/uptime)
back() { local now; now=$(cut -d. -f1 /proc/uptime); sudo date -s "@$((real + now - up))" > /dev/null; echo "clock back at $(date -u)"; }
trap back EXIT
cd apps/api || exit 1
bad=0
for day in 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31; do
  sudo date -s "2027-01-$day 10:00:00 +0800" > /dev/null
  if npx vitest run test/http/workflows.test.ts > "/tmp/day-$day.txt" 2>&1; then echo "DAY $day passes"; else
    echo "DAY $day fails: $(sed -E 's/\x1b\[[0-9;]*m//g' "/tmp/day-$day.txt" | grep -m1 'AssertionError')"
    sed -E 's/\x1b\[[0-9;]*m//g' "/tmp/day-$day.txt" | grep -E "FAIL|Tests  " | sort -u
    bad=1
  fi
done
[ "$bad" = 0 ]
