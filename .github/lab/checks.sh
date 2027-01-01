#!/usr/bin/env bash
# #812: the release after an outage of Docker Hub, once more. Go reads /etc/hosts again after five seconds.
set -eo pipefail
mkdir -p lab-out
bash rehearsal.sh
