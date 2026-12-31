#!/usr/bin/env bash
# The search window's test on a stack that is seeded on 15 January, forty times for each window.
set -o pipefail
mkdir -p lab-out
sudo timedatectl set-ntp false 2>/dev/null || true
sudo systemctl stop chrony chronyd systemd-timesyncd 2>/dev/null || true
real=$(date +%s); up=$(cut -d. -f1 /proc/uptime)
back() { local now; now=$(cut -d. -f1 /proc/uptime); sudo date -s "@$((real + now - up))" > /dev/null; echo "clock back at $(date -u)"; }
docker compose down -v --remove-orphans > /dev/null 2>&1
trap back EXIT
sudo date -s "2027-01-15 10:00:00 +0800"
docker compose up -d --no-build --wait mailpit api worker web 2>&1 | tail -20 || { echo "the stack does not start"; exit 1; }
cd apps/e2e || exit 1
case "$1" in
  window-*) npx playwright test tests/menu.spec.ts -g "the search window" --repeat-each=40 --workers=2 --retries=0 --reporter=list && npx playwright test tests/menu.spec.ts --workers=2 --retries=0 --reporter=list ;;
  broken-*) npx playwright test tests/menu.spec.ts -g "the search window" --workers=1 --retries=0 --reporter=list ;;
esac
