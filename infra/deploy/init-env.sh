#!/usr/bin/env bash
# Writes /opt/orderpilot/.env, once, as the deploy user:
#
#   bash /opt/orderpilot/init-env.sh
#
# Generated secrets go straight into the file and are never printed. Running it
# again changes nothing if the file exists; it only lists what is still empty,
# by name. Richie fills the empty ones with an editor (nano .env).
set -euo pipefail

# The tests set another folder; on the server it is always this one.
APP_DIR="${APP_DIR:-/opt/orderpilot}"
ENV_FILE="$APP_DIR/.env"

if [ ! -f "$ENV_FILE" ]; then
  umask 077
  {
    echo "# The live demo's settings. Mode 600. Never commit or paste this file."
    echo "APP_ENV=demo"
    echo "NODE_ENV=production"
    echo "DEMO_MODE=true"
    echo "DATA_ORIGIN=synthetic"
    echo "COOKIE_SECURE=true"
    echo "TRUST_PROXY_HOPS=2"
    echo "APPROVER_GROUP=on"
    echo "APPROVAL_LIMITS=off"
    echo "SWAGGER_ENABLED=false"
    echo "# off keeps what visitors enter: the demo is not reset at night. See docs/deploy.md."
    echo "DEMO_RESET=on"
    echo "S3_REGION=ap-southeast-1"
    echo "REGISTRY_PREFIX=ghcr.io/xiu2809xiu-rgb/orderpilot"
    echo "IMAGE_TAG=none"
    echo "# Generated here."
    echo "JWT_SECRET=$(openssl rand -hex 32)"
    echo "BANK_FINGERPRINT_KEY=$(openssl rand -hex 32)"
    echo "METRICS_TOKEN=$(openssl rand -hex 32)"
    echo "# Yours to fill in. See docs/deploy.md."
    echo "DEPLOY_DOMAIN="
    echo "DATABASE_URL="
    echo "DIRECT_URL="
    echo "S3_BUCKET="
    echo "S3_ACCESS_KEY_ID="
    echo "S3_SECRET_ACCESS_KEY="
    echo "BACKUP_S3_BUCKET="
    echo "BACKUP_S3_ACCESS_KEY_ID="
    echo "BACKUP_S3_SECRET_ACCESS_KEY="
    echo "AI_PROVIDER=mock"
    echo "# For a real provider, add its key line here yourself, for example GEMINI_API_KEY=."
  } >"$ENV_FILE"
  chmod 600 "$ENV_FILE"
  echo "Created $ENV_FILE with generated secrets (not shown)."
fi

# Names only, never values. grep answers 1 when no line matches, which is the good
# case here, and with "set -e" and "pipefail" that ended the script without a word.
# Any other answer, such as a file it cannot read, still stops it.
empty=$({ grep -E '^[A-Z0-9_]+=$' "$ENV_FILE" || [ "$?" -eq 1 ]; } | cut -d= -f1 | tr '\n' ' ')
if [ -n "$empty" ]; then
  echo "Still empty: $empty"
else
  echo "Nothing is empty."
fi
