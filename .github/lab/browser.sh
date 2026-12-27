#!/usr/bin/env bash
mkdir -p lab-out
status=0
root=$(pwd)
measure() {
  # The limits, the heaps and the one vision job of the server.
  cat > lab-out/limits.yml <<'YML'
services:
  api:
    mem_limit: 640m
    environment:
      NODE_OPTIONS: --max-old-space-size=384
      DOCUMENT_READ_HEAP_MB: 192
      DOCUMENT_VISION_HEAP_MB: 384
      DOCUMENT_VISION_CONCURRENCY: 1
  worker:
    mem_limit: 640m
    environment:
      NODE_OPTIONS: --max-old-space-size=256
      DOCUMENT_READ_HEAP_MB: 192
      DOCUMENT_VISION_HEAP_MB: 384
      DOCUMENT_VISION_CONCURRENCY: 1
YML
  dc() { docker compose -f docker-compose.yml -f lab-out/limits.yml "$@"; }
  dc up -d --no-build --wait api worker
  echo "== who runs what"
  dc exec -T api sh -c 'echo api API_RUNS_JOBS=$API_RUNS_JOBS'
  dc exec -T worker sh -c 'echo worker API_RUNS_JOBS=$API_RUNS_JOBS'
  dc exec -T worker node dist/worker/healthcheck.js; echo "worker health check: $?"
  sleep 20
  echo "== at rest"; docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}'
  ( while true; do docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}'; done > lab-out/stats.txt ) &
  sampler=$!
  (cd apps/e2e && npx playwright test tests/document-upload.spec.ts tests/document-review.spec.ts tests/document-fields-types.spec.ts tests/document-type.spec.ts tests/order-from-po.spec.ts tests/document-pages.spec.ts --workers=2 --retries=0 --reporter=list) || status=1
  kill $sampler
  echo "== the most each one used"
  node -e '
    const most = {}; const unit = { KiB: 1 / 1024, MiB: 1, GiB: 1024, B: 1 / 1048576 };
    for (const line of require("fs").readFileSync("lab-out/stats.txt", "utf8").split("\n")) {
      const m = /(\S+) ([\d.]+)([A-Za-z]+) \//.exec(line); if (!m) continue;
      most[m[1]] = Math.max(most[m[1]] ?? 0, Number(m[2]) * unit[m[3]]);
    }
    for (const [name, mb] of Object.entries(most)) console.log(name, mb.toFixed(0) + " MB");'
  echo "== the peak the kernel saw"
  for s in api worker; do echo "$s $(dc exec -T $s sh -c 'cat /sys/fs/cgroup/memory.peak; cat /sys/fs/cgroup/memory.events' | tr '\n' ' ')"; done
  echo "== the worker's log"; dc logs worker --no-log-prefix | tail -n 12
  echo "== jobs in the API's log"; dc logs api --no-log-prefix | grep -c -E "document (was )?read|fields read" || true
  for s in worker api; do
    from=$(date +%s%N); dc stop $s; to=$(date +%s%N)
    id=$(dc ps -aq $s)
    echo "== stop $s: $(( (to - from) / 1000000 )) ms, exit $(docker inspect --format '{{.State.ExitCode}}, out of memory {{.State.OOMKilled}}' "$id")"
    dc logs $s --no-log-prefix | tail -n 3
  done
}
case "$1" in
  half-a) cd apps/e2e; npx playwright test --shard=1/2 --workers=2 --retries=1 --reporter=list || status=1 ;;
  half-b) cd apps/e2e; npx playwright test --shard=2/2 --workers=2 --retries=1 --reporter=list || status=1 ;;
  measure) measure ;;
esac
cd "$root"
if [ "$1" != measure ]; then docker compose logs worker --no-log-prefix > lab-out/worker.log 2>&1; docker compose logs api --no-log-prefix > lab-out/api.log 2>&1; fi
exit $status
