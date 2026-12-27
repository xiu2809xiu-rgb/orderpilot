#!/usr/bin/env bash
# Every statement the database gets, with its time, while nobody uses the site.
set -x
mkdir -p lab-out
sql() { docker compose exec -T postgres psql -U orderpilot -d orderpilot -v ON_ERROR_STOP=1 -c "$1"; }
sql "ALTER SYSTEM SET log_line_prefix = '%m|%a|%p|'"
sql "ALTER SYSTEM SET log_timezone = 'UTC'"
sql "ALTER SYSTEM SET log_statement = 'all'"
if [ "$1" = now ]; then
  docker compose -f docker-compose.yml -f quiet-stack.yml up -d --no-build --wait api worker web
  docker compose exec -T api true
  docker inspect --format '{{json .Config.Healthcheck.Test}}' "$(docker compose ps -q api)"
fi
sql "SELECT pg_reload_conf()"
since=$(date -u +%Y-%m-%dT%H:%M:%SZ)
status=0
if [ "$1" = now ]; then
  (cd apps/e2e && QUIET_OUT="$GITHUB_WORKSPACE/lab-out" QUIET_MINUTES=185 npx playwright test tests/quiet-measure.spec.ts --workers=1 --retries=0 --reporter=list) || status=1
else
  # The image's own health check, and nobody ever comes: does this way of measuring see its questions?
  sleep 900
fi
docker compose logs --no-log-prefix --since "$since" postgres > lab-out/postgres.log 2>&1
docker compose logs --no-log-prefix --since "$since" api worker | tail -n 60 > lab-out/services.log 2>&1
docker compose ps -a
set +x
node quiet-read.mjs lab-out/postgres.log "$([ "$1" = now ] && echo lab-out/page.log || echo -)" | tee lab-out/result.txt
if [ "$1" = now ]; then echo; echo "What the page asked for after its last use:"; sed -n '/LAST USE/,$p' lab-out/page.log | grep -v " minute " | cut -c12-19,25- | sort | uniq -c | sort -k2 | tail -n 80; grep " minute " lab-out/page.log | cut -c12-; fi
exit $status
