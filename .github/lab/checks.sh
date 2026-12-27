#!/usr/bin/env bash
# A rehearsal of the server's releases with real images (#721): the version that
# is live was started by hand, then a release without images, a release that does
# not start, a good one, and two roll-backs. PostgreSQL and MinIO stand in for
# Neon and S3, and "docker login" and "docker pull" do nothing, because the images
# are built here.
set -uo pipefail
ROOT=$PWD; OUT=$ROOT/lab-out; mkdir -p "$OUT"
OLD_SHA=d051fd693bbeb337bf3071e11285bae18bfbbab5
OLD=${OLD_SHA:0:12}; NEW=$(git rev-parse HEAD); NEW=${NEW:0:12}; BROKEN=broken000001
status=0
ok()  { echo "OK     $*" | tee -a "$OUT/result.txt"; }
bad() { echo "WRONG  $*" | tee -a "$OUT/result.txt"; status=1; }
expect() { if [ "$2" = "$3" ]; then ok "$1: $3"; else bad "$1: expected '$2', got '$3'"; fi; }

docker compose down -v > /dev/null 2>&1
sudo rm -rf /usr/local/lib/android /usr/share/dotnet /usr/local/.ghcup /opt/ghc

git fetch -q --depth 1 origin "$OLD_SHA" && git worktree add -q "$RUNNER_TEMP/old" "$OLD_SHA" || { bad "the old commit"; exit 1; }
build() {
  docker buildx build --builder default -q --target runtime --build-arg GIT_SHA="$2" -f "$1/apps/api/Dockerfile" -t "rehearsal/orderpilot-api:$2" "$1" \
    && docker buildx build --builder default -q --target migrate -f "$1/apps/api/Dockerfile" -t "rehearsal/orderpilot-migrate:$2" "$1" \
    && docker buildx build --builder default -q -f "$1/apps/web/Dockerfile" -t "rehearsal/orderpilot-web:$2" "$1"
}
date +"%T building"
build "$RUNNER_TEMP/old" "$OLD" > "$OUT/build-old.txt" 2>&1 & a=$!
build "$ROOT" "$NEW" > "$OUT/build-new.txt" 2>&1 & b=$!
wait $a || { bad "the old images"; tail -40 "$OUT/build-old.txt"; exit 1; }
wait $b || { bad "the new images"; tail -40 "$OUT/build-new.txt"; exit 1; }
printf 'FROM rehearsal/orderpilot-api:%s\nCMD ["node","-e","process.exit(1)"]\n' "$NEW" \
  | docker buildx build --builder default -q -t "rehearsal/orderpilot-api:$BROKEN" - > /dev/null
docker tag "rehearsal/orderpilot-migrate:$NEW" "rehearsal/orderpilot-migrate:$BROKEN"
docker tag "rehearsal/orderpilot-web:$NEW" "rehearsal/orderpilot-web:$BROKEN"
date +"%T built"

sudo install -d -o "$USER" /opt/orderpilot; cd /opt/orderpilot || exit 1
files="docker-compose.prod.yml Caddyfile deploy.sh backup.sh init-env.sh"
stand_in_storage() {
  sed -i -e 's|^  S3_REGION: .*|&\n  S3_ENDPOINT: http://minio:9000|' \
    -e 's|S3_FORCE_PATH_STYLE: "false"|S3_FORCE_PATH_STYLE: "true"|' \
    -e 's|S3_CREATE_BUCKET: "false"|S3_CREATE_BUCKET: "true"|' docker-compose.prod.yml
}
for f in $files; do cp "$RUNNER_TEMP/old/infra/deploy/$f" .; done
# As on the server: the line Richie added by hand.
sed -i 's|^    image: redis:.*|&\n    user: redis|' docker-compose.prod.yml
stand_in_storage
bash init-env.sh > /dev/null
put() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
put DEPLOY_DOMAIN localhost
put DATABASE_URL "postgresql://orderpilot@postgres:5432/orderpilot"
put DIRECT_URL "postgresql://orderpilot@postgres:5432/orderpilot"
put S3_BUCKET rehearsal; put S3_ACCESS_KEY_ID rehearsal; put S3_SECRET_ACCESS_KEY rehearsal-secret
put BACKUP_S3_BUCKET unused; put BACKUP_S3_ACCESS_KEY_ID unused; put BACKUP_S3_SECRET_ACCESS_KEY unused
put REGISTRY_PREFIX rehearsal/orderpilot; put IMAGE_TAG "$OLD"
C="docker compose --env-file .env -f docker-compose.prod.yml"

$C up -d redis > "$OUT/start.txt" 2>&1
docker run -d --name rehearsal-postgres --network orderpilot_default --network-alias postgres \
  -e POSTGRES_USER=orderpilot -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=orderpilot pgvector/pgvector:0.8.7-pg18-trixie > /dev/null
docker run -d --name rehearsal-minio --network orderpilot_default --network-alias minio \
  -e MINIO_ROOT_USER=rehearsal -e MINIO_ROOT_PASSWORD=rehearsal-secret "$(docker image ls --format '{{.Repository}}:{{.Tag}}' orderpilot/minio | head -1)" > /dev/null
for _ in $(seq 1 60); do docker exec rehearsal-postgres pg_isready -h 127.0.0.1 -U orderpilot > /dev/null 2>&1 && break; sleep 1; done
$C --profile tools run --rm migrate >> "$OUT/start.txt" 2>&1 || { bad "the old migrations"; tail -30 "$OUT/start.txt"; exit 1; }
$C --profile tools run --rm migrate node dist/database/seed/seed.js >> "$OUT/start.txt" 2>&1 || { bad "the old seed"; tail -30 "$OUT/start.txt"; exit 1; }
$C up -d >> "$OUT/start.txt" 2>&1
code() { curl -sk -m 3 -o /dev/null -w '%{http_code}' https://localhost/api/v1/auth/me; }
for _ in $(seq 1 90); do [ "$(code)" = 401 ] && break; sleep 1; done
expect "the old version, started by hand, answers" 401 "$(code)"
$C cp caddy:/data/caddy/pki/authorities/local/root.crt root.crt > /dev/null 2>&1

running() { $C ps --format '{{.Image}}' "$1" | sed -n '1s/.*://p'; }
smoke() {
  for _ in $(seq 1 40); do [ "$(code)" = 401 ] && break; sleep 0.5; done
  if NODE_EXTRA_CA_CERTS=/opt/orderpilot/root.crt node "$ROOT/scripts/stack-smoke.mjs" https://localhost --swagger-off > "$OUT/smoke-$1.txt" 2>&1
  then ok "$1: the site works from outside"; else bad "$1: the smoke test"; cat "$OUT/smoke-$1.txt"; fi
}
all_run() { expect "$1: what runs" "$2 $2 $2" "$(running api) $(running worker) $(running web)"; }
( while :; do printf '%s %s\n' "$(date +%s.%N)" "$(code)"; sleep 0.4; done > "$OUT/poll.txt" ) & poll=$!
# How long the API did not answer since the given moment.
away() { awk -v from="$1" -v what="$2" '$1 >= from && $2 != 401 { if (!first) first = $1; last = $1 } END { if (first) printf "       %s: the API did not answer for %.1f s\n", what, last - first + 0.4; else printf "       %s: the API always answered\n", what }' "$OUT/poll.txt" | tee -a "$OUT/result.txt"; }

cat > "$RUNNER_TEMP/stand-ins.sh" <<'STAND'
docker() {
  case "$*" in
    login*) cat > /dev/null; return 0 ;;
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
release() { echo token | BASH_ENV="$RUNNER_TEMP/stand-ins.sh" GHCR_USER=rehearsal bash deploy.sh release "$1" > "$OUT/release-$2.txt" 2>&1; }

# The deploy's own files, as the workflow copies them.
for f in $files; do cp "$ROOT/infra/deploy/$f" .; done
stand_in_storage

echo "== a release whose images are not there"; t=$(date +%s.%N)
release missing00001 no-images; expect "no images: exit code" 1 $?
tail -4 "$OUT/release-no-images.txt"; all_run "no images" "$OLD"; smoke no-images; away "$t" "no images"
expect "no images: recorded" "" "$(cat .release 2>/dev/null)"

echo "== a release that does not start"; t=$(date +%s.%N)
release "$BROKEN" broken; expect "broken: exit code" 1 $?
tail -4 "$OUT/release-broken.txt"; all_run broken "$OLD"; smoke broken; away "$t" broken
expect "broken: recorded" "" "$(cat .release 2>/dev/null)"

echo "== the release"; t=$(date +%s.%N)
release "$NEW" new; expect "new: exit code" 0 $?
tail -4 "$OUT/release-new.txt"; all_run new "$NEW"; smoke new; away "$t" new
expect "new: recorded" "$NEW $OLD" "$(tr '\n' ' ' < .release | sed 's/ $//')"
expect "new: images kept" "$(printf '%s\n' "$NEW" "$OLD" | sort | tr '\n' ' ')" "$(docker image ls --format '{{.Tag}}' rehearsal/orderpilot-api | sort | tr '\n' ' ')"
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' | tee -a "$OUT/result.txt"

echo "== the roll-back"; t=$(date +%s.%N)
bash deploy.sh rollback > "$OUT/rollback.txt" 2>&1; expect "roll-back: exit code" 0 $?
tail -2 "$OUT/rollback.txt"; all_run roll-back "$OLD"; smoke roll-back; away "$t" roll-back

echo "== forward again"; t=$(date +%s.%N)
bash deploy.sh rollback > "$OUT/forward.txt" 2>&1; expect "forward: exit code" 0 $?
tail -2 "$OUT/forward.txt"; all_run forward "$NEW"; smoke forward; away "$t" forward
bash deploy.sh status > "$OUT/status.txt" 2>&1; head -2 "$OUT/status.txt"

kill $poll
$C logs --tail 200 api worker web caddy redis > "$OUT/logs.txt" 2>&1
echo "== result"; cat "$OUT/result.txt"
exit $status
