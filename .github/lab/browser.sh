#!/usr/bin/env bash
# The whole browser suite of main on a later day, on a stack that is seeded that day.
set -o pipefail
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
docker compose down -v --remove-orphans > /dev/null 2>&1
move "${1##*-}"; date
docker compose up -d --no-build --wait mailpit api worker web 2>&1 | tail -20 || { echo "the stack does not start"; exit 1; }
docker compose ps -a
cd apps/e2e || exit 1
npx playwright test --workers=2 --retries=0 --reporter=list
