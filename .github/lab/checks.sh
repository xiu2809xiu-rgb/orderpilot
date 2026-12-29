#!/usr/bin/env bash
# The nightly reset (#731): its integration tests, and the built script against this job's own stores.
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
step pnpm --filter @orderpilot/shared build
step pnpm --filter @orderpilot/synthetic-data build
step pnpm --filter @orderpilot/synthetic-documents build
prepared() { pnpm --filter @orderpilot/api db:generate > /dev/null && (cd apps/api && node scripts/prepare.mjs client); }
api() { (cd apps/api && npx vitest run "$@"); }
COPY=db-2026-12-29.dump
reset() { local at=$(date +%s%3N); timeout 90 node dist/database/demo-reset/demo-reset.js "$@"; echo "=== exit $?, $(( $(date +%s%3N) - at )) ms"; }
ask() { docker compose exec -T postgres psql -U orderpilot -d orderpilot -At -c "$1"; }
case "$1" in
  tests)
    step prepared
    step api --project integration test/http/demo-reset.test.ts test/http/auth-options.test.ts test/http/auth-sessions.test.ts test/database/harness.test.ts test/database/append-only.test.ts
    echo "API OK"
    ;;
  script)
    step prepared
    step pnpm --filter @orderpilot/api build
    cd apps/api
    export APP_ENV=demo COOKIE_SECURE=true S3_CREATE_BUCKET=true
    export JWT_SECRET=a-long-random-secret-for-this-test-only-0123456789 BANK_FINGERPRINT_KEY=made-up-fingerprint-key-for-this-test-0001
    base=postgresql://orderpilot:orderpilot@127.0.0.1:5432
    export DATABASE_URL=$base/orderpilot DIRECT_URL=$base/orderpilot
    set +e
    echo "--- usage"; reset; reset check; reset run --backup ../../etc/passwd; reset check --backup "$COPY" more
    echo "--- a database with no tables"; reset check --backup "$COPY"
    npx prisma migrate deploy | tail -2
    echo "--- a database nobody seeded"; reset check --backup "$COPY"
    node dist/database/seed/seed.js | tail -12
    echo "--- the demo"; reset check --backup "$COPY"
    echo "--- other settings"
    APP_ENV=local reset check --backup "$COPY"
    DEMO_MODE=false reset run --backup "$COPY"
    DIRECT_URL= reset run --backup "$COPY"
    DIRECT_URL=$base/other reset run --backup "$COPY"
    JWT_SECRET=short reset run --backup "$COPY"
    echo "--- the reset"; ask 'select count(*) from "AuditEvent"'; reset run --backup "$COPY"
    ask 'select action, changes from "AuditEvent" order by sequence desc limit 1'
    ask 'select count(*) from "AuditEvent"'
    echo "--- somebody else holds a table"
    docker compose exec -d postgres psql -U orderpilot -d orderpilot -c 'begin; lock table "SalesOrder" in access share mode; select pg_sleep(40)'
    sleep 2; reset run --backup "$COPY"
    ask 'select count(*) from "User"'
    sleep 30
    echo "--- Redis is away"; docker compose stop redis 2>/dev/null; reset check --backup "$COPY"; reset run --backup "$COPY"; docker compose start redis 2>/dev/null
    echo "--- the document store is away"; docker compose stop minio 2>/dev/null; reset run --backup "$COPY"; docker compose start minio 2>/dev/null
    echo "--- the database is away"; docker compose stop postgres 2>/dev/null; reset run --backup "$COPY"; docker compose start --wait postgres 2>/dev/null; sleep 3
    echo "--- and once more"; reset run --backup "$COPY"
    ask 'select action from "AuditEvent" order by sequence desc limit 1'
    echo "SCRIPT DONE"
    ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
