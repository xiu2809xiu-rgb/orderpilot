#!/usr/bin/env bash
# The nightly backup of the database, run by orderpilot-backup.timer as deploy.
# It dumps Neon over its direct URL, keeps seven days on the server and copies
# the dump to a separate bucket whose key cannot touch the documents. The
# documents bucket has object versioning switched on in the Lightsail console
# (docs/deploy.md), so it needs no copy here. At night the demo then goes back to
# its sample data (reset-demo.sh, ADR 0126).
#
#   backup.sh          the nightly run
#   backup.sh reset    by hand: the copy, then the reset, at any hour
#   backup.sh restore <file>   see docs/deploy.md; it only prints the command
set -euo pipefail

# Bash reads a script while it runs it, and a release copies a new file over this
# one. Inside the braces all of it is read before any of it runs.
{
# The tests set other folders; on the server it is always these two.
cd "${APP_DIR:-/opt/orderpilot}"
BACKUPS="${BACKUP_DIR:-/var/backups/orderpilot}"
COMPOSE=(docker compose --env-file .env -f docker-compose.prod.yml --profile tools)

case "${1:-}" in
  "" | reset) ;;
  restore)
    echo "Restore is a deliberate act: follow docs/deploy.md, section 'Restore a backup'."
    exit 2
    ;;
  *) echo "Usage: backup.sh | backup.sh reset" >&2; exit 2 ;;
esac

# Read one name, not the whole file: a URL holds & and ?, which a shell would
# take for syntax if the file were sourced. With no such line grep answers 1, and
# the script would end there without a word instead of naming what is missing.
BACKUP_S3_BUCKET=$({ grep -E '^BACKUP_S3_BUCKET=' .env || [ "$?" -eq 1 ]; } | head -n1 | cut -d= -f2-)
: "${BACKUP_S3_BUCKET:?BACKUP_S3_BUCKET is empty in .env}"

# One at a time with a release: deploy.sh says why, and takes its turn the same way.
exec 9<.
flock -w 1800 9 || { echo "A release or a backup has run for half an hour. No copy was made." >&2; exit 1; }
export HAS_TURN=yes

# The dump is written as this user, because the folder belongs to it and the
# container has no capability to override that.
USER_ID="$(id -u):$(id -g)"

# A second copy on one day gets the time in its name. It must not take the place of
# the first, which may be the only one from before a reset.
stamp=$(date -u +%Y-%m-%d)
file="db-${stamp}.dump"
if [ -e "${BACKUPS}/${file}" ]; then file="db-${stamp}T$(date -u +%H%M%S).dump"; fi

"${COMPOSE[@]}" run --rm --no-deps --user "$USER_ID" backup sh -c \
  'pg_dump --format=custom --no-owner --file=/backups/'"$file"'.partial "$DIRECT_URL" && mv /backups/'"$file"'.partial /backups/'"$file"
"${COMPOSE[@]}" run --rm --no-deps --user "$USER_ID" backup-upload \
  s3 cp "/backups/${file}" "s3://${BACKUP_S3_BUCKET}/db/${file}" --only-show-errors

# Seven days on this server. The copies in the bucket are not pruned here, so the
# key needs no permission to delete there; a dump is small, and docs/deploy.md
# says to clear old ones by hand now and then.
# A .partial is what a failed dump leaves behind.
find "$BACKUPS" \( -name 'db-*.dump' -o -name 'db-*.partial' \) -mtime +7 -delete
echo "Backup ${file} done."

# 19 and 20 in UTC are 03:00 to 04:59 in Singapore. The hour is asked because the
# timer makes up for a night the server was off as soon as it is on again, and by
# day nobody's orders may go.
case "${1:-}:$(date -u +%H)" in
  reset:* | :19 | :20) bash reset-demo.sh "$file" ;;
esac
exit 0
}
