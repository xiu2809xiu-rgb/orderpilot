#!/usr/bin/env bash
# #812: the whole rehearsal once more, which now waits until its machine sees Docker Hub again.
set -eo pipefail
mkdir -p lab-out
bash rehearsal.sh
