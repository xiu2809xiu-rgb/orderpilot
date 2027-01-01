#!/usr/bin/env bash
# Puts the live demo back to its sample data: what visitors ordered, uploaded, sent
# and changed goes, and so do their sign-ins (#731, ADR 0126). backup.sh runs it with
# the name of the copy that it has just made and uploaded, and never without one:
#
#   backup.sh          at night, by the timer
#   backup.sh reset    by hand, at any hour
#
# DEMO_RESET=off in .env holds it. The site is away for some seconds. It is
# stopped only when nothing speaks against the reset, and it starts again whether
# that worked or not. The reset is one transaction: it happens whole or not at all.
set -euo pipefail

# Bash reads a script while it runs it, and a release copies a new file over this
# one. Inside the braces all of it is read before any of it runs.
{
cd "${APP_DIR:-/opt/orderpilot}"
COMPOSE=(docker compose --env-file .env -f docker-compose.prod.yml --profile tools)
NAME=orderpilot-demo-reset
RESET=("${COMPOSE[@]}" run --rm --no-deps --name "$NAME" migrate node dist/database/demo-reset/demo-reset.js)
copy="${1:-}"

if [ "${HAS_TURN:-}" != yes ] || [ -z "$copy" ]; then
  echo "Run this instead: bash backup.sh reset. It makes the copy that a reset needs." >&2
  exit 2
fi

# No such line, or "on", lets it run. Any other word is somebody's wish to hold it.
wish=$({ grep -E '^DEMO_RESET=' .env || [ "$?" -eq 1 ]; } | tail -n1 | cut -d= -f2-)
if [ -n "$wish" ] && [ "$wish" != on ]; then
  echo "DEMO_RESET is \"$wish\" in .env, so the demo keeps its data."
  exit 0
fi

# The copy is the only way back, so it is read to its end first.
"${COMPOSE[@]}" run --rm --no-deps --user "$(id -u):$(id -g)" backup \
  pg_restore --file=/dev/null "/backups/${copy}" \
  || { echo "The copy ${copy} cannot be read. Not reset." >&2; exit 1; }

# Somebody who took the site down is at work on it, maybe putting a copy back.
running=$("${COMPOSE[@]}" ps --services --status running)
if ! grep -qx api <<<"$running"; then
  echo "The API does not run, so somebody may be at work here. Not reset." >&2
  exit 1
fi

# A run that was cut off can have left its container, and with it the name.
docker rm -f "$NAME" >/dev/null 2>&1 || true
"${RESET[@]}" check --backup "$copy" \
  || { echo "Not reset. The site was not touched." >&2; exit 1; }

# From here on the site starts again, also when this fails or is stopped.
bring_back() {
  code=$?
  set +e
  trap '' TERM INT HUP
  # First of all: a reset that still ran would empty the tables under the site.
  docker rm -f "$NAME" >/dev/null 2>&1
  bash deploy.sh start || exit 1
  if [ "$code" -eq 0 ]; then
    echo "The demo is fresh, and the site runs. How it was before is in ${copy}."
  else
    echo "The reset ended with code ${code}: read the lines above. The site runs." >&2
  fi
  # The messages that visitors sent go too, and a restart empties the inbox. After 5
  # the demo is fresh as well: only old files or old jobs are left over.
  if [ "$code" -eq 0 ] || [ "$code" -eq 5 ]; then
    "${COMPOSE[@]}" restart mailpit || {
      echo "The test inbox was not emptied. It drops each message after a day." >&2
      [ "$code" -ne 0 ] || code=1
    }
  fi
  exit "$code"
}
trap bring_back EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP

"${COMPOSE[@]}" stop api worker
# The script gives up by itself long before this.
timeout 900 "${RESET[@]}" run --backup "$copy"
exit 0
}
