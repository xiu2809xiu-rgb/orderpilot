#!/usr/bin/env bash
# Runs on the server as deploy, called by .github/workflows/deploy.yml over SSH:
#
#   printf '%s' "$GHCR_TOKEN" | GHCR_USER=name bash deploy.sh release <tag>
#   bash deploy.sh rollback      go back to the previous release, no pull of a new one
#   bash deploy.sh status
#
# The GHCR token comes in on stdin, is used for one `docker login` and is logged
# out again on exit, so the server keeps no GitHub credential. A release is:
# pull, migrate, start. If any step fails, the previous tag is started again and
# the script still exits non-zero, so the workflow shows red even when the
# roll-back worked.
set -euo pipefail

cd /opt/orderpilot
RELEASE_FILE=.release
COMPOSE=(docker compose --env-file .env -f docker-compose.prod.yml)

current_tag() { sed -n 1p "$RELEASE_FILE" 2>/dev/null || true; }
previous_tag() { sed -n 2p "$RELEASE_FILE" 2>/dev/null || true; }

set_tag() {
  # IMAGE_TAG is the only line of .env that deploy changes.
  if grep -q '^IMAGE_TAG=' .env; then
    sed -i "s|^IMAGE_TAG=.*|IMAGE_TAG=$1|" .env
  else
    echo "IMAGE_TAG=$1" >>.env
  fi
}

# Up to 120 s for the API to answer /health/ready, which checks the database,
# Redis and storage. The image's own health check asks the same path.
wait_healthy() {
  for _ in $(seq 1 60); do
    if "${COMPOSE[@]}" exec -T api wget -q -O /dev/null http://127.0.0.1:3000/health/ready 2>/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

start_stack() {
  # Chained with && because the callers use it after ||, where set -e is off.
  "${COMPOSE[@]}" up -d --remove-orphans api worker \
    && wait_healthy \
    && "${COMPOSE[@]}" up -d --remove-orphans
}

case "${1:-}" in
  status)
    echo "current:  $(current_tag)"
    echo "previous: $(previous_tag)"
    "${COMPOSE[@]}" ps
    exit 0
    ;;
  rollback)
    prev=$(previous_tag)
    if [ -z "$prev" ]; then echo "No previous release is recorded." >&2; exit 1; fi
    cur=$(current_tag)
    set_tag "$prev"
    start_stack
    printf '%s\n%s\n' "$prev" "$cur" >"$RELEASE_FILE"
    echo "Rolled back to $prev."
    exit 0
    ;;
  release) ;;
  *) echo "Usage: deploy.sh release <tag> | rollback | status" >&2; exit 2 ;;
esac

tag="${2:?Give the image tag}"
case "$tag" in
  *[!A-Za-z0-9._-]*) echo "Bad tag" >&2; exit 2 ;;
esac
: "${GHCR_USER:?Set GHCR_USER}"

trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null

old=$(current_tag)
[ -n "$old" ] || old=none

fail() {
  echo "Release $tag failed at: $1" >&2
  if [ "$old" != "none" ]; then
    echo "Starting $old again." >&2
    set_tag "$old"
    if start_stack; then
      echo "Rolled back to $old." >&2
    else
      echo "The roll-back did not become healthy either. Read the logs." >&2
    fi
  fi
  exit 1
}

set_tag "$tag"
"${COMPOSE[@]}" pull api migrate web || fail "pull"
# Migrate first. If it fails, the old containers have not been touched.
"${COMPOSE[@]}" --profile tools run --rm migrate || fail "migrate"
start_stack || fail "start or health check"

printf '%s\n%s\n' "$tag" "$old" >"$RELEASE_FILE"
echo "Released $tag (previous: $old)."
