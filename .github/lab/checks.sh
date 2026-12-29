#!/usr/bin/env bash
# Each step is a call of step(), which ends the job at the first failure (see lab/menus5/checks.sh).
set -eo pipefail
mkdir -p lab-out
step() { echo "=== $*"; "$@" || { echo "STEP FAILED: $*"; exit 1; }; }
case "$1" in
  types) step pnpm typecheck; echo "TYPES OK" ;;
  *) echo "STEP FAILED: no variant $1"; exit 1 ;;
esac
