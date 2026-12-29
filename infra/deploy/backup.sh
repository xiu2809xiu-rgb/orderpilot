#!/usr/bin/env bash
# The nightly backup of the database, run by orderpilot-backup.timer as deploy.
# It dumps Neon over its direct URL, keeps seven days on the server and copies
# the dump to a separate bucket whose key cannot touch the documents. The
# documents bucket has object versioning switched on in the Lightsail console
# (docs/deploy.md), so it needs no copy here.
#
#   backup.sh          the nightly run
#   backup.sh restore <file>   see docs/deploy.md; it only prints the command
set -euo pipefail

# The tests set another folder; on the server it is always this one.
cd "${APP_DIR:-/opt/orderpilot}"
COMPOSE=(docker compose --env-file .env -f docker-compose.prod.yml --profile tools)

if [ "${1:-}" = "restore" ]; then
  echo "Restore is a deliberate act: follow docs/deploy.md, section 'Restore a backup'."
  exit 2
fi

# Read one name, not the whole file: a URL holds & and ?, which a shell would
# take for syntax if the file were sourced. With no such line grep answers 1, and
# the script would end there without a word instead of naming what is missing.
BACKUP_S3_BUCKET=$({ grep -E '^BACKUP_S3_BUCKET=' .env || [ "$?" -eq 1 ]; } | head -n1 | cut -d= -f2-)
: "${BACKUP_S3_BUCKET:?BACKUP_S3_BUCKET is empty in .env}"
# The dump is written as this user, because the folder belongs to it and the
# container has no capability to override that.
USER_ID="$(id -u):$(id -g)"

stamp=$(date -u +%Y-%m-%d)
file="db-${stamp}.dump"

"${COMPOSE[@]}" run --rm --no-deps --user "$USER_ID" backup sh -c \
  'pg_dump --format=custom --no-owner --file=/backups/'"$file"'.partial "$DIRECT_URL" && mv /backups/'"$file"'.partial /backups/'"$file"
"${COMPOSE[@]}" run --rm --no-deps --user "$USER_ID" backup-upload \
  s3 cp "/backups/${file}" "s3://${BACKUP_S3_BUCKET}/db/${file}" --only-show-errors

# Seven days on this server. The copies in the bucket are not pruned here, so the
# key needs no permission to delete there; a dump is small, and docs/deploy.md
# says to clear old ones by hand now and then.
# A .partial is what a failed dump leaves behind.
find /var/backups/orderpilot \( -name 'db-*.dump' -o -name 'db-*.partial' \) -mtime +7 -delete
echo "Backup ${file} done."
