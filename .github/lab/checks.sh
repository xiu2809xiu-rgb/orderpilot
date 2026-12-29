#!/usr/bin/env bash
# The nightly reset of the demo (#731) as on the server: real images, the production compose file,
# the user deploy and the systemd unit. PostgreSQL and MinIO stand in for Neon and S3, the hour is
# told by a stand-in for `date`, and "docker login" and "docker pull" do nothing.
set -uo pipefail
ROOT=$PWD; OUT=$ROOT/lab-out; mkdir -p "$OUT"
if [ "$1" = tests ]; then
  step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
  step pnpm --filter @orderpilot/shared build
  step pnpm --filter @orderpilot/synthetic-data build
  step pnpm --filter @orderpilot/synthetic-documents build
  prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
  api() { (cd apps/api && npx vitest run "$@"); }
  step prepared
  step api --project integration test/http/demo-reset.test.ts test/http/auth-options.test.ts test/http/auth-sessions.test.ts test/database/harness.test.ts test/database/append-only.test.ts
  echo "API OK"
  exit 0
fi

# The visitors' sessions, which are not kept with the results.
STATE=$(mktemp -d)
status=0
tell()  { echo "$*" | tee -a "$OUT/result.txt"; }
ok()    { tell "OK     $*"; }
bad()   { tell "WRONG  $*"; status=1; }
note()  { tell "       $*"; }
say()   { tell "== $(date +%T) $*"; }
expect() { if [ "$2" = "$3" ]; then ok "$1: $3"; else bad "$1: expected '$2', got '$3'"; fi; }
has()   { if grep -qF -- "$2" "$OUT/$3.txt"; then ok "$1: says '$2'"; else bad "$1: does not say '$2'"; tail -12 "$OUT/$3.txt"; fi; }

docker compose down -v > /dev/null 2>&1
SHA=$(git rev-parse HEAD); NEW=${SHA:0:12}; NEXT=next00000001; OLDER=older0000001

say "building"
( docker buildx build --builder default -q --target runtime --build-arg GIT_SHA="$NEW" -f apps/api/Dockerfile -t "rehearsal/orderpilot-api:$NEW" . \
  && docker buildx build --builder default -q --target migrate -f apps/api/Dockerfile -t "rehearsal/orderpilot-migrate:$NEW" . \
  && docker buildx build --builder default -q -f apps/web/Dockerfile -t "rehearsal/orderpilot-web:$NEW" . ) > "$OUT/build.txt" 2>&1 & images=$!
pnpm --filter @orderpilot/e2e exec playwright install --with-deps chromium > "$OUT/chromium.txt" 2>&1 || bad "Chromium"
wait $images || { bad "the images"; tail -40 "$OUT/build.txt"; exit 1; }
df -h / | tail -1
for image in api migrate web; do docker tag "rehearsal/orderpilot-$image:$NEW" "rehearsal/orderpilot-$image:$NEXT"; done
# An image from before the reset: the same one, with the script under another name.
printf 'FROM rehearsal/orderpilot-migrate:%s\nUSER root\nRUN mv dist/database/demo-reset dist/database/not-there-yet\nUSER node\n' "$NEW" \
  | docker buildx build --builder default -q -t "rehearsal/orderpilot-migrate:$OLDER" - > /dev/null || bad "the older image"

say "the server, as bootstrap.sh makes it"
sudo adduser --disabled-password --gecos "" deploy > /dev/null; sudo usermod -aG docker deploy
sudo install -d -m 755 -o deploy -g deploy /opt/orderpilot; sudo install -d -m 700 -o deploy -g deploy /var/backups/orderpilot
sudo install -d -m 777 /opt/rehearsal
for f in docker-compose.prod.yml Caddyfile deploy.sh backup.sh reset-demo.sh init-env.sh; do sudo install -m 755 -o deploy -g deploy "infra/deploy/$f" "/opt/orderpilot/$f"; done
for f in orderpilot-backup.service orderpilot-backup.timer; do sudo install -m 644 "infra/deploy/$f" "/etc/systemd/system/$f"; done
cat > /opt/rehearsal/stand-ins.sh <<'STAND'
date() { if [ "$*" = "-u +%H" ]; then echo "${FAKE_HOUR:-05}"; else command date "$@"; fi; }
docker() {
  case "$*" in
    login*)
      cat > /dev/null
      { command docker inspect -f 'api {{.State.Running}}' orderpilot-api-1; command docker ps -q --filter name=orderpilot-demo-reset | sed 's/^/reset /'; } > /opt/rehearsal/at-login.txt
      return 0 ;;
    logout*) return 0 ;;
    *" pull api migrate web")
      local tag; tag=$(sed -n 's/^IMAGE_TAG=//p' .env)
      for i in api migrate web; do
        command docker image inspect "rehearsal/orderpilot-$i:$tag" > /dev/null 2>&1 || { echo "no such image: $i:$tag" >&2; return 1; }
      done
      return 0 ;;
  esac
  command docker "$@"
}
STAND
cd /opt/orderpilot || exit 1
as() { sudo -u deploy -H env BASH_ENV=/opt/rehearsal/stand-ins.sh FAKE_HOUR="${HOUR:-05}" GHCR_USER=rehearsal "$@"; }
C() { as docker compose --env-file .env -f docker-compose.prod.yml "$@"; }
put() { if as grep -q "^$1=" .env; then as sed -i "s|^$1=.*|$1=$2|" .env; else as bash -c "echo '$1=$2' >> .env"; fi; }
hour() { # what the unit takes for the hour of the day, in UTC
  sudo install -d /etc/systemd/system/orderpilot-backup.service.d
  printf '[Service]\nEnvironment=BASH_ENV=/opt/rehearsal/stand-ins.sh FAKE_HOUR=%s\n' "$1" | sudo tee /etc/systemd/system/orderpilot-backup.service.d/rehearsal.conf > /dev/null
  sudo systemctl daemon-reload
}
as sed -i -e 's|^  S3_REGION: .*|&\n  S3_ENDPOINT: http://minio:9000|' \
  -e 's|S3_FORCE_PATH_STYLE: "false"|S3_FORCE_PATH_STYLE: "true"|' \
  -e 's|S3_CREATE_BUCKET: "false"|S3_CREATE_BUCKET: "true"|' \
  -e 's|^      AWS_PAGER: ""|&\n      AWS_ENDPOINT_URL_S3: http://minio:9000|' docker-compose.prod.yml
as sed -i -e 's|^      - "80:80"|      - "127.0.0.1:80:80"|' -e 's|^      - "443:443"|      - "127.0.0.1:443:443"|' docker-compose.prod.yml
expect "Caddy on the loopback address" 2 "$(as grep -c '^      - "127.0.0.1:' docker-compose.prod.yml)"
note "who has port 443 here: $(sudo ss -Htanp 'sport = :443' | head -3 | tr -s ' ' | tr '\n' ';')"
as bash init-env.sh
expect "a new .env lets the demo reset" 1 "$(as grep -c '^DEMO_RESET=on$' .env)"
put DEPLOY_DOMAIN localhost
put DATABASE_URL "postgresql://orderpilot@postgres:5432/orderpilot"; put DIRECT_URL "postgresql://orderpilot@postgres:5432/orderpilot"
put S3_BUCKET rehearsal; put S3_ACCESS_KEY_ID rehearsal; put S3_SECRET_ACCESS_KEY rehearsal-secret
put BACKUP_S3_BUCKET backups; put BACKUP_S3_ACCESS_KEY_ID rehearsal; put BACKUP_S3_SECRET_ACCESS_KEY rehearsal-secret
put REGISTRY_PREFIX rehearsal/orderpilot; put IMAGE_TAG "$NEW"

C up -d redis > "$OUT/start.txt" 2>&1
docker run -d --restart always --name rehearsal-postgres --network orderpilot_default --network-alias postgres \
  -e POSTGRES_USER=orderpilot -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=orderpilot pgvector/pgvector:0.8.7-pg18-trixie > /dev/null
docker run -d --restart always --name rehearsal-minio --network orderpilot_default --network-alias minio \
  -e MINIO_ROOT_USER=rehearsal -e MINIO_ROOT_PASSWORD=rehearsal-secret "$(docker image ls --format '{{.Repository}}:{{.Tag}}' orderpilot/minio | head -1)" > /dev/null
for _ in $(seq 1 60); do docker exec rehearsal-postgres pg_isready -h 127.0.0.1 -U orderpilot > /dev/null 2>&1 && break; sleep 1; done
C --profile tools run --rm migrate >> "$OUT/start.txt" 2>&1 || { bad "the migrations"; tail -30 "$OUT/start.txt"; exit 1; }
C --profile tools run --rm migrate node dist/database/seed/seed.js >> "$OUT/start.txt" 2>&1 || { bad "the seed"; tail -30 "$OUT/start.txt"; exit 1; }
C --profile tools run --rm --no-deps backup-upload s3 mb s3://backups >> "$OUT/start.txt" 2>&1 || { bad "the backup bucket"; tail -30 "$OUT/start.txt"; }

sql() { docker exec rehearsal-postgres psql -U orderpilot -d "${DB:-orderpilot}" -Atc "$1"; }
rows() { sql "select table_name || ' ' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1"; }
objects() { docker run --rm --network orderpilot_default -e AWS_ACCESS_KEY_ID=rehearsal -e AWS_SECRET_ACCESS_KEY=rehearsal-secret -e AWS_DEFAULT_REGION=ap-southeast-1 \
  -e AWS_ENDPOINT_URL_S3=http://minio:9000 amazon/aws-cli:2.44.1 s3api list-objects-v2 --bucket "$1" --query 'length(Contents || `[]`)' --output text; }
rows > "$OUT/rows-seed.txt"
C up -d >> "$OUT/start.txt" 2>&1
code() { curl -sk -m 3 -o /dev/null -w '%{http_code}' https://localhost/api/v1/auth/me; }
answers() { for _ in $(seq 1 "${1:-120}"); do [ "$(code)" = 401 ] && return 0; sleep 0.5; done; return 1; }
answers 240; expect "the site answers" 401 "$(code)"
if [ "$(code)" != 401 ]; then
  # Without the site from outside there is nothing to rehearse.
  tail -5 "$OUT/start.txt"; sudo ss -tanp | grep ':443' | head; C ps -a; C logs --tail 40 caddy api; exit 1
fi
C exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > "$OUT/root.crt"; export NODE_EXTRA_CA_CERTS=$OUT/root.crt

( while :; do printf '%s %s\n' "$(date +%s.%N)" "$(code)"; sleep 0.25; done > "$OUT/poll.txt" ) & poll=$!
away() { awk -v from="$1" -v what="$2" '$1 >= from && $2 != 401 { if (!first) first = $1; last = $1 } END { if (first) printf "       %s: the API did not answer for %.1f s\n", what, last - first + 0.3; else printf "       %s: the API always answered\n", what }' "$OUT/poll.txt" | tee -a "$OUT/result.txt"; }
smoke() { answers; if node "$ROOT/scripts/stack-smoke.mjs" https://localhost --swagger-off > "$OUT/smoke-$1.txt" 2>&1; then ok "$1: the site works from outside"; else bad "$1: the smoke test"; cat "$OUT/smoke-$1.txt"; fi; }
visitor() { (cd "$ROOT" && node lab-visitor.mjs https://localhost "$1" "$STATE/$2.json") | tee -a "$OUT/result.txt"; [ "${PIPESTATUS[0]}" = 0 ] || status=1; }
stamped() { while IFS= read -r line; do printf '%(%T)T %s\n' -1 "$line"; done; }
by_hand() { as bash backup.sh reset 2>&1 | stamped > "$OUT/$1.txt"; return "${PIPESTATUS[0]}"; }
night() { sudo systemctl start orderpilot-backup.service; local end=$?; sudo journalctl -u orderpilot-backup.service --no-pager -o short-precise --since "$2" > "$OUT/$1.txt"; return $end; }
now() { date '+%F %T'; }
no_reset_left() { expect "$1: no container of the reset is left" "" "$(docker ps -aq --filter name=orderpilot-demo-reset)"; }
hold_lock() { docker exec -d rehearsal-postgres psql -U orderpilot -d orderpilot -c "begin; lock table \"SalesOrder\" in access share mode; select pg_sleep($1)"; sleep 1; }
free_lock() { sql "select count(pg_terminate_backend(pid)) from pg_stat_activity where query like '%pg_sleep%' and pid <> pg_backend_pid()" > /dev/null; }
in_the_middle() { for _ in $(seq 1 400); do [ "$(docker inspect -f '{{.State.Running}}' orderpilot-api-1 2>/dev/null)" = false ] && [ -n "$(docker ps -q --filter name=orderpilot-demo-reset)" ] && return 0; sleep 0.1; done; bad "it never was in the middle of a reset"; }
started() { docker inspect -f '{{.State.StartedAt}}' orderpilot-api-1; }
from_outside() { node "$ROOT/scripts/deploy/check-demo-reset.mjs" https://localhost > "$OUT/$1.txt" 2>&1; }

say "before any reset"
from_outside check-never; expect "the look from outside, before any reset" 1 $?; has "the look from outside" "The demo has never been reset." check-never
visitor visit a
expect "files in the document store" 1 "$(objects rehearsal)"

say "a run by day only saves"; t=$(date +%s.%N)
hour 05; night day "$(now)"; expect "by day: the unit ends well" 0 $?; has "by day" "done." day
expect "by day: copies" 1 "$(sudo ls /var/backups/orderpilot | wc -l)"
visitor kept a; away "$t" "by day"

say "by hand, with pages open"
( cd "$ROOT/apps/e2e" && node lab-open-page.mjs https://localhost "$OUT/pages" > "$OUT/pages.txt" 2>&1; echo $? > "$OUT/pages.exit" ) &
for _ in $(seq 1 300); do [ -f "$OUT/pages/ready" ] && break; sleep 0.5; done
[ -f "$OUT/pages/ready" ] || { bad "the pages did not open"; cat "$OUT/pages.txt"; }
t=$(date +%s.%N); by_hand hand; expect "by hand: exit code" 0 $?
cat "$OUT/hand.txt"
rows > "$OUT/rows-reset.txt"; note "rows that differ from a fresh seed: $(diff "$OUT/rows-seed.txt" "$OUT/rows-reset.txt" | grep '^>' | tr '\n' ' ')"
has "by hand" "The demo is back at its sample data." hand; has "by hand" "Gone: 1 order, 1 document, 1 stored file" hand; has "by hand" "The demo is fresh, and the site runs." hand
no_reset_left "by hand"; smoke hand; away "$t" "by hand"
expect "files in the document store" 0 "$(objects rehearsal)"
expect "copies on the server" 2 "$(sudo ls /var/backups/orderpilot | grep -c '\.dump$')"
expect "copies in the bucket" 2 "$(objects backups)"
expect "the second copy of a day has the time in its name" 1 "$(sudo ls /var/backups/orderpilot | grep -Ec '^db-[0-9-]{10}T[0-9]{6}\.dump$')"
visitor gone a
from_outside check-after; expect "the look from outside, after a reset" 0 $?; tail -1 "$OUT/check-after.txt"
touch "$OUT/pages/go-on"
for _ in $(seq 1 240); do [ -f "$OUT/pages.exit" ] && break; sleep 0.5; done
tee -a "$OUT/result.txt" < "$OUT/pages.txt"; expect "the open pages" 0 "$(cat "$OUT/pages.exit" 2>/dev/null)"
back=$(awk -v from="$t" '$1 >= from && $2 != 401 { last = $1 } END { print last }' "$OUT/poll.txt")
grep ^DIALOG "$OUT/pages.txt" | while read -r _ name at; do note "$name: the dialog came $(awk "BEGIN { printf \"%.1f\", $at - $back }") s after the API was back"; done

say "the way back: the copy from before the reset, as the runbook says"
copy=$(sudo ls /var/backups/orderpilot | grep T); docker exec rehearsal-postgres createdb -U orderpilot restored
as docker run --rm --network orderpilot_default -e RESTORE_URL=postgresql://orderpilot@postgres:5432/restored -v /var/backups/orderpilot:/backups:ro postgres:18-alpine \
  sh -c "pg_restore --no-owner --clean --if-exists --dbname=\"\$RESTORE_URL\" /backups/$copy" > "$OUT/restore.txt" 2>&1; expect "the restore" 0 $?; tail -3 "$OUT/restore.txt"
put DATABASE_URL "postgresql://orderpilot@postgres:5432/restored"; put DIRECT_URL "postgresql://orderpilot@postgres:5432/restored"; put DEMO_RESET off
C up -d api worker > /dev/null 2>&1; answers; sleep 2; visitor back a
t=$(date +%s.%N); hour 19; night held "$(now)"; expect "held: the unit ends well" 0 $?; has "held" 'DEMO_RESET is "off" in .env, so the demo keeps its data.' held; visitor back a; away "$t" held
put DATABASE_URL "postgresql://orderpilot@postgres:5432/orderpilot"; put DIRECT_URL "postgresql://orderpilot@postgres:5432/orderpilot"; put DEMO_RESET on
C up -d api worker > /dev/null 2>&1; answers; sleep 2

sent() { sudo nsenter -t "$(docker inspect -f '{{.State.Pid}}' rehearsal-postgres)" -n cat /proc/net/dev | awk '/eth0:/ { sub(/.*eth0:/, ""); print $9 }'; }
wal() { sql "select pg_current_wal_lsn() - '0/0'::pg_lsn"; }
size() { sql "select pg_database_size('orderpilot')"; }
mb() { awk "BEGIN { printf \"%.2f MB\", $1 / 1000000 }"; }
say "a night, by the timer's unit"; visitor visit b; t=$(date +%s.%N); sent0=$(sent); wal0=$(wal); size0=$(size)
hour 19; night night "$(now)"; expect "at night: the unit ends well" 0 $?; cat "$OUT/night.txt"; no_reset_left "at night"; smoke night; away "$t" "at night"; visitor gone b
note "a night (the copy, the reset, the start of the API and the worker, one smoke test): the database sent $(mb $(( $(sent) - sent0 ))), wrote $(mb $(( $(wal) - wal0 ))) of change history, and is $(mb "$(size)") large (before: $(mb "$size0"))"
note "the newest copy: $(mb "$(sudo ls -l /var/backups/orderpilot | awk '/\.dump$/ { s = $5 } END { print s }')")"

say "somebody else holds a table"; visitor visit c; hold_lock 90; t=$(date +%s.%N)
by_hand locked; expect "locked: exit code" 4 $?; tail -5 "$OUT/locked.txt"; free_lock
has locked "The reset ended with code 4" locked; no_reset_left locked; smoke locked; away "$t" locked; visitor kept c

say "stopped in the middle"; hold_lock 90; t=$(date +%s.%N); since=$(now)
sudo systemctl start --no-block orderpilot-backup.service; in_the_middle; sudo systemctl stop orderpilot-backup.service
sudo journalctl -u orderpilot-backup.service --no-pager -o short-precise --since "$since" > "$OUT/stopped.txt"; tail -12 "$OUT/stopped.txt"; free_lock
note "the unit: $(systemctl show -p Result -p ExecMainStatus orderpilot-backup.service | tr '\n' ' ')"
no_reset_left stopped; smoke stopped; away "$t" stopped; visitor kept c

say "a power cut in the middle"; hold_lock 90; t=$(date +%s.%N)
sudo systemctl start --no-block orderpilot-backup.service; in_the_middle
sudo systemctl kill -s KILL --kill-whom=all orderpilot-backup.service; sudo systemctl restart docker
answers 240; expect "after a power cut the site is back by itself" 401 "$(code)"; note "left of the reset: $(docker ps -a --filter name=orderpilot-demo-reset --format '{{.Names}} {{.Status}}')"
smoke power-cut; away "$t" "power cut"; visitor kept c
sudo systemctl reset-failed orderpilot-backup.service 2>/dev/null
hour 19; night after-cut "$(now)"; expect "the next night: the unit ends well" 0 $?; smoke after-cut; visitor gone c

say "the API was stopped by somebody"; C stop api > /dev/null 2>&1
by_hand taken-down; expect "taken down: exit code" 1 $?; has "taken down" "The API does not run, so somebody may be at work here. Not reset." taken-down
expect "taken down: the API is left alone" false "$(docker inspect -f '{{.State.Running}}' orderpilot-api-1)"
as bash deploy.sh start > "$OUT/start-again.txt" 2>&1; expect "deploy.sh start" 0 $?; answers; visitor visit d

say "an image from before the reset"; was=$(started); put IMAGE_TAG "$OLDER"; t=$(date +%s.%N)
by_hand older; expect "older: exit code" 1 $?; has older "Not reset. The site was not touched." older; put IMAGE_TAG "$NEW"
expect "older: the API was not restarted" "$was" "$(started)"; away "$t" older; no_reset_left older; visitor kept d

say "a release waits for its turn"; hold_lock 9; sudo systemctl start --no-block orderpilot-backup.service; in_the_middle
echo token | as bash deploy.sh release "$NEXT" 2>&1 | stamped > "$OUT/release.txt"; expect "the release: exit code" 0 "${PIPESTATUS[1]}"
expect "at the release's start" "api true" "$(tr '\n' ' ' < /opt/rehearsal/at-login.txt | sed 's/ $//')"
expect "what runs" "$NEXT" "$(C ps --format '{{.Image}}' api | sed -n '1s/.*://p')"
note "the unit: $(systemctl show -p Result -p ExecMainStatus orderpilot-backup.service | tr '\n' ' ')"; smoke release; visitor gone d

say "memory"; copy=$(sudo ls /var/backups/orderpilot | grep '\.dump$' | tail -1)
C --profile tools run --rm --no-deps migrate sh -c "node dist/database/demo-reset/demo-reset.js run --backup $copy > /dev/null; echo \"peak \$(( \$(cat /sys/fs/cgroup/memory.peak) / 1048576 )) MiB of \$(( \$(cat /sys/fs/cgroup/memory.max) / 1048576 ))\"" 2>/dev/null | tail -1 | while read -r line; do note "the reset's memory: $line"; done

say "a slower network to the database"; pid=$(docker inspect -f '{{.State.Pid}}' rehearsal-postgres); sudo modprobe sch_netem 2>/dev/null
for ms in 0 2 10; do
  if [ $ms -gt 0 ]; then sudo nsenter -t "$pid" -n tc qdisc replace dev eth0 root netem delay ${ms}ms 2>"$OUT/netem.txt" || { note "no way to slow it here: $(head -1 "$OUT/netem.txt")"; break; }; fi
  at=$(date +%s%3N); C --profile tools run --rm --no-deps migrate node dist/database/demo-reset/demo-reset.js run --backup "$copy" > "$OUT/slow-$ms.txt" 2>&1; end=$?
  note "$ms ms more for each answer: $(( $(date +%s%3N) - at )) ms, exit $end"
done
sudo nsenter -t "$pid" -n tc qdisc del dev eth0 root 2>/dev/null

expect "no half copy is left" 0 "$(sudo ls /var/backups/orderpilot | grep -c partial)"
kill $poll
C logs --tail 300 api worker web caddy redis > "$OUT/logs.txt" 2>&1
grep -c '"level":50' "$OUT/logs.txt" | sed 's/^/errors in the last logs: /'
echo "== result"; cat "$OUT/result.txt"
exit $status
