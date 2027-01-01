#!/usr/bin/env bash
# Runs on the server as deploy, called by .github/workflows/deploy.yml over SSH:
#
#   printf '%s' "$GHCR_TOKEN" | GHCR_USER=name bash deploy.sh release <tag>
#   bash deploy.sh rollback      go back to the previous release, no pull of a new one
#   bash deploy.sh start         start the API and the worker that were stopped
#   bash deploy.sh status
#
# The GHCR token comes in on stdin, is used for one `docker login` and is logged
# out again on exit, so the server keeps no GitHub credential. A release is:
# pull, migrate, start. When the pull or the migration fails, what runs is left
# alone. When the start fails, the previous tag is started again. The script exits
# non-zero either way, so the workflow shows red even when the roll-back worked.
set -euo pipefail

# Bash reads a script while it runs it, and the next release copies a new file
# over this one. Inside the braces all of it is read before any of it runs.
{
cd "${APP_DIR:-/opt/orderpilot}"
RELEASE_FILE=.release
COMPOSE=(docker compose --env-file .env -f docker-compose.prod.yml)

# A release, the nightly copy and the reset of the demo wait for one another
# (ADR 0126), because each stops, starts or saves what another one changes. The
# folder itself is the lock, so there is no file that another user could own.
take_turn() {
  # What one of them starts belongs to its turn.
  if [ "${HAS_TURN:-}" = yes ]; then return 0; fi
  exec 9<.
  flock -w 1800 9 || {
    echo "A release, a backup or a reset has run for half an hour. Nothing was started." >&2
    exit 1
  }
}

current_tag() { sed -n 1p "$RELEASE_FILE" 2>/dev/null || true; }
previous_tag() { sed -n 2p "$RELEASE_FILE" 2>/dev/null || true; }

api_ready() {
  "${COMPOSE[@]}" exec -T api wget -q -O /dev/null http://127.0.0.1:3000/health/ready 2>/dev/null
}

# What runs although no release is recorded: the live site was first started by
# hand, after its first release had failed. Without this, the next release would
# have nothing to go back to, and its clean-up would remove those images. An API
# that does not answer is nothing to go back to either.
running_tag() {
  api_ready || return 0
  "${COMPOSE[@]}" ps --format '{{.Image}}' api | sed -n '1s/.*://p' || true
}

set_tag() {
  # IMAGE_TAG is the only line of .env that deploy changes.
  if grep -q '^IMAGE_TAG=' .env; then
    sed -i "s|^IMAGE_TAG=.*|IMAGE_TAG=$1|" .env
  else
    echo "IMAGE_TAG=$1" >>.env
  fi
}

# Up to 120 s for the API and the worker. The API answers /health/ready, which
# checks the database, Redis and storage. The worker has no port: it beats while
# it reaches Redis, and its check reads how old the last beat is. Without the
# worker no document is read and no reminder is sent, and nobody would see why.
wait_healthy() {
  for _ in $(seq 1 60); do
    if api_ready && "${COMPOSE[@]}" exec -T worker node dist/worker/healthcheck.js 2>/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

# The images that the app's containers need and the server lacks. Ours are here
# already and the others are pinned, so mostly nothing is. It comes before anything
# that runs is touched, because the start would fetch one halfway. "pull --policy
# missing" would ask the registry for a pinned image every time, and then a registry
# that is away would hold up a release that needs nothing from it. The images of the
# nightly copy are not among them: it fetches its own.
fetch_missing() {
  local images image
  images=$("${COMPOSE[@]}" config --images) || return 1
  for image in $images; do
    docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image" || return 1
  done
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
  start)
    # For reset-demo.sh, which stops the two for a moment. The same containers run
    # again: nothing is made anew, whatever .env and the compose file say by now.
    take_turn
    if "${COMPOSE[@]}" start api worker && wait_healthy; then exit 0; fi
    echo "The API or the worker does not answer. Read the logs." >&2
    exit 1
    ;;
  rollback)
    take_turn
    prev=$(previous_tag)
    cur=$(current_tag)
    # "none" is what a first release records, and the same tag twice means the
    # same commit was released again: neither is a release to go back to.
    if [ -z "$prev" ] || [ "$prev" = "none" ] || [ "$prev" = "$cur" ]; then
      echo "No previous release is recorded." >&2
      exit 1
    fi
    set_tag "$prev"
    # On failure put the tag back, so a later plain `docker compose up` is not
    # left pointing at an image that did not start.
    fetch_missing || {
      set_tag "$cur"
      echo "An image is missing and cannot be fetched. Nothing that runs was touched." >&2
      exit 1
    }
    start_stack || { set_tag "$cur"; echo "Roll-back to $prev failed." >&2; exit 1; }
    printf '%s\n%s\n' "$prev" "$cur" >"$RELEASE_FILE"
    echo "Rolled back to $prev."
    exit 0
    ;;
  release) ;;
  *) echo "Usage: deploy.sh release <tag> | rollback | start | status" >&2; exit 2 ;;
esac

tag="${2:?Give the image tag}"
case "$tag" in
  *[!A-Za-z0-9._-]*) echo "Bad tag" >&2; exit 2 ;;
esac
: "${GHCR_USER:?Set GHCR_USER}"
take_turn

trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT
docker login ghcr.io -u "$GHCR_USER" --password-stdin >/dev/null

old=$(current_tag)
[ -n "$old" ] || old=$(running_tag)
[ -n "$old" ] || old=none

# Until the start, only the tag in .env has changed, and what the migrate step had
# already done to the database, which nothing undoes. Starting the old version
# again would restart it for nothing, with the new release's compose file.
fail_before_start() {
  echo "Release $tag failed at: $1" >&2
  [ "$old" = "none" ] || set_tag "$old"
  echo "Nothing that runs was touched." >&2
  exit 1
}

fail_start() {
  echo "Release $tag failed at: start or health check" >&2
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
"${COMPOSE[@]}" pull api migrate web || fail_before_start "pull"
fetch_missing || fail_before_start "pull"
"${COMPOSE[@]}" --profile tools run --rm migrate || fail_before_start "migrate"
start_stack || fail_start

printf '%s\n%s\n' "$tag" "$old" >"$RELEASE_FILE"

# The 2 GB server has a small disk and main deploys many times a day. Rollback
# needs only the previous tag, so every other tag of our three images is removed
# (by tag, not by age: an image's age is its build time, and the previous release
# may be older than any cut-off). Best effort: a failure never fails a release.
prefix=$(sed -n 's/^REGISTRY_PREFIX=//p' .env | head -n1)
if [ -n "$prefix" ]; then
  for image in api migrate web; do
    docker image ls --format '{{.Tag}}' "${prefix}-${image}" 2>/dev/null \
      | while read -r t; do
          if [ "$t" != "$tag" ] && [ "$t" != "$old" ]; then
            docker image rm "${prefix}-${image}:${t}" >/dev/null 2>&1 || true
          fi
        done
  done
  docker image prune -f >/dev/null 2>&1 || true
fi

echo "Released $tag (previous: $old)."
exit 0
}
